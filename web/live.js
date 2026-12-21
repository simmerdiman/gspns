// Live arrivals (NSmart, via our Cloudflare worker, see worker/): when will the bus of a ride leg really reach
// the boarding stop, and where is it now. Falls back silently to the timetable when anything is missing.
"use strict";

window.Live = (() => {
  const URL_ = localStorage.getItem("gspns.live") || window.LIVE_URL || "";   // index.html; localStorage overrides for testing
  const TTL = 20000;
  const cache = new Map();                            // nsmart id -> {t, p: Promise<buses>}

  const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
  const base = l => String(l).toUpperCase().replace(/\s+/g, "");

  function station(stopIdx) {
    const ns = net && net.data && net.data.ns;
    return ns && ns[stopIdx] ? ns[stopIdx] : 0;
  }

  function buses(id) {
    const c = cache.get(id);
    if (c && Date.now() - c.t < TTL) return c.p;
    const p = fetch(`${URL_}/arr?s=${id}`).then(r => (r.ok ? r.json() : { buses: [] })).then(d => d.buses || []).catch(() => []);
    cache.set(id, { t: Date.now(), p });
    return p;
  }

  const sameLine = (a, b) => { const x = base(a), y = base(b); return x === y || x.replace(/[^0-9]/g, "") === y; };
  const sameHead = (head, t) => { const h = fold(head), x = fold(t); return !x || x.includes(h) || h.includes(x.slice(-8)); };
  const at = s => { const id = station(s); return URL_ && id ? buses(id) : Promise.resolve([]); };      // every bus coming to a stop

  // the live bus for a ride leg: same line (any of the grouped lines), heading the same way, nearest to the plan
  async function forLeg(l, plan) {
    if (!URL_ || !l || l.type !== "ride") return null;
    const P = net.pats[l.p], id = station(P.stops[l.from]);
    if (!id) return null;
    const list = await buses(id);
    if (!list.length) return null;
    const lines = (l.alt || [P.line]).map(base);
    const head = fold(P.head.split(" - ").at(-1));
    const planned = l.dep - (Date.now() - plan.date) / 1000;           // seconds until the planned departure
    let best = null;
    for (const b of list) {
      const bl = base(b.l);
      if (!lines.some(x => x === bl || x.replace(/[^0-9]/g, "") === bl)) continue;
      const sameWay = !b.t || fold(b.t).includes(head) || head.includes(fold(b.t).slice(-8));
      const score = Math.abs(b.s - planned) + (sameWay ? 0 : 1800) + (b.live ? 0 : 300);
      if (!best || score < best.score) best = { ...b, score };
    }
    if (!best || Math.abs(best.s - planned) > 40 * 60) return null;
    return { sec: best.s, live: best.live, lat: best.lat, lng: best.lng, line: best.l, at: Date.now() };
  }

  // "in 4 min" with a pulsing dot when it comes from the bus GPS
  function badge(r) {
    if (!r) return "";
    const m = Math.max(0, Math.round((r.sec - (Date.now() - r.at) / 1000) / 60));
    return `<span class="live ${r.live ? "gps" : ""}">${r.live ? '<i class="dot"></i>' : ""}${m <= 0 ? T("liveNow") : T("inMin", { m })}</span>`;
  }

  return { forLeg, badge, at, sameLine, sameHead, enabled: () => !!URL_ };
})();
