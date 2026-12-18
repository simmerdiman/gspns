// Address search inside the app: places.json (OpenStreetMap, rebuilt daily) + bus stops from network.json.
// No external service at runtime; Nominatim is asked only when nothing is found locally.
// Input may be Serbian (Latin or Cyrillic), Russian or English: everything is folded to plain Latin
// (č/ć -> c, š -> s, ž -> z, đ/dj -> d) before matching.
"use strict";

const Geo = (() => {
  const CY = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "ž", з: "z", и: "i", й: "j", к: "k", л: "l",
    м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "č", ш: "š", щ: "šč",
    ъ: "", ы: "i", ь: "", э: "e", ю: "ju", я: "ja", ђ: "đ", ј: "j", љ: "lj", њ: "nj", ћ: "ć", џ: "dž", і: "i", ї: "ji", є: "je" };
  // Russian / English words -> the Serbian word used in names (applied before folding)
  const WORDS = [
    [/автовокзал\S*|автобусн\S*\s+(станц|вокзал)\S*|bus\s+station/g, "autobuska stanica"],
    [/железнодорожн\S*\s+вокзал\S*|ж\.?\s*д\.?\s+вокзал\S*|вокзал\S*|ж\/д|(?<=\s)жд(?=\s)|(railway|train)\s+station/g, "železnička stanica"],
    [/бульв\S*|boulevard|blvd\.?/g, "bulevar"], [/освобожд\S*/g, "oslobođenja"], [/проспект\S*/g, "bulevar"],
    [/(^|\s)(улица|ул\.?|street|st\.)(?=\s|$)/g, " "], [/площад\S*|square/g, "trg"], [/набережн\S*|embankment/g, "kej"],
    [/рын(ок|ке|ка)\S*|market/g, "pijaca"], [/(петроварадинск\S*\s+)?крепост\S*|(petrovaradin\s+)?fortress/g, "petrovaradinska tvrđava"],
    [/университет\S*|university/g, "univerzitet"], [/больниц\S*|hospital/g, "bolnica"], [/аптек\S*|pharmacy/g, "apoteka"],
    [/центр(?=\s|$)|center|centre/g, "centar"], [/нов(ый|ого|ом)\s+сад\S*/g, "novi sad"], [/мост(?=\s|$)|bridge/g, "most"],
    [/церк\S*|храм\S*|church/g, "crkva"], [/школ\S*|school/g, "škola"], [/стадион\S*/g, "stadion"], [/пляж\S*|beach/g, "štrand"],
  ];
  const RU_END = [[/([сц]к)(ая|ий|ой|ое)(?=\s|$)/g, "$1а"], [/ого(?=\s|$)/g, "ог"], [/ль(?=[аеиоуяюё\s]|$)/g, "љ"],
    [/нь(?=[аеиоуяюё\s]|$)/g, "њ"], [/дж/g, "ђ"], [/(^|[\sаеиоуыэюяё])е/g, "$1је"]];

  function fold(s) {
    let t = " " + String(s).toLowerCase() + " ";
    for (const [re, rep] of WORDS) t = t.replace(re, rep);
    if (/[\u0400-\u04ff]/.test(t)) {
      for (const [re, rep] of RU_END) t = t.replace(re, rep);
      t = t.replace(/[\u0400-\u04ff]/g, c => CY[c] ?? c);
    }
    return t.replace(/đ|dj|dž|dz/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ").trim();
  }

  // ---------------------------------------------------------------- index
  let data = null, loading = null, grid = null;
  const dec = (a, b) => [(a + 4500000) / 1e5, (b + 1900000) / 1e5];

  function load() {
    if (!loading) loading = fetch("places.json", { cache: "no-cache" }).then(r => r.json()).then(d => {
      const towns = d.towns.map(([name, a, b]) => ({ name, key: fold(name), ll: dec(a, b) }));
      const streets = d.streets.map(([name, ti, a, b]) => ({ name, ti, ll: dec(a, b), key: fold(name), nums: new Map() }));
      for (const [si, num, a, b] of d.addr) streets[si].nums.set(num.toLowerCase(), { num, ll: dec(a, b) });
      const poi = d.poi.map(([name, ti, a, b, alt]) => ({ name, ti, ll: dec(a, b),
        key: fold(name) + (alt ? " | " + alt.split("|").map(fold).join(" | ") : "") }));
      data = { towns, streets, poi, built: d.built };
      return data;
    }).catch(e => { loading = null; throw e; });
    return loading;
  }

  function stops() {
    if (typeof net === "undefined" || !net) return [];
    if (!net._geoStops) {
      const seen = new Map();
      net.name.forEach((n, i) => { const k = fold(n); if (!seen.has(k)) seen.set(k, { name: n, key: k, ll: [net.lat[i], net.lon[i]] }); });
      net._geoStops = [...seen.values()];
    }
    return net._geoStops;
  }

  // how well the query words match a name: every query word must start some word of the name
  function score(qw, key) {
    const kw = key.split(" ");
    let s = 0;
    for (let qi = 0; qi < qw.length; qi++) {
      const w = qw[qi], typing = qi === qw.length - 1;   // the last word may still be half typed
      let best = 0;
      for (const k of kw) {
        if (k === w) { best = typing ? 2.05 : 3; break; }
        if (k.startsWith(w)) best = Math.max(best, w.length >= 3 ? 2 : 1);
      }
      if (!best) return 0;
      s += best;
    }
    if (key.startsWith(qw[0])) s += 1;
    return s - Math.min(2, Math.max(0, kw.length - qw.length) * 0.15);
  }

  function townName(ti) { return data.towns[ti] ? data.towns[ti].name : ""; }

  // nearest existing house number on a street (for "Kisačka 51" when only 49 and 53 are mapped)
  function nearNum(st, num) {
    const n = parseInt(num, 10);
    let best = null, bd = Infinity;
    for (const v of st.nums.values()) {
      const m = parseInt(v.num, 10);
      if (isNaN(m) || (m % 2) !== (n % 2)) continue;    // same side of the street
      if (Math.abs(m - n) < bd) { bd = Math.abs(m - n); best = v; }
    }
    return bd <= 20 ? best : null;
  }

  async function local(q, limit = 8) {
    await load();
    let text = q.trim(), num = null;
    const m = text.match(/^(.*?\D)[\s,]*(\d+\s*[a-zA-Zа-яА-Я]?)\s*$/);
    if (m && m[1].trim() && /[^\d\s,]/.test(m[1])) { text = m[1]; num = m[2].replace(/\s+/g, "").toLowerCase(); }
    let qw = fold(text).split(" ").filter(Boolean);
    // a town name in the query ("Kisačka Futog") narrows the search
    let town = null;
    for (let ti = 0; ti < data.towns.length; ti++) {
      const tw = data.towns[ti].key.split(" ");
      const i = qw.findIndex((w, j) => tw.every((x, k) => qw[j + k] === x));
      if (i >= 0 && qw.length > tw.length) { town = ti; qw = qw.filter((_, j) => j < i || j >= i + tw.length); break; }
    }
    if (!qw.length) return [];
    const out = [];
    const nsBonus = ti => (ti === 0 ? 1.2 : 0);
    for (const st of data.streets) {
      if (town !== null && st.ti !== town) continue;
      const s = score(qw, st.key);
      if (!s) continue;
      const base = { full: townName(st.ti), ns: st.ti === 0 };
      const big = Math.min(1.5, Math.log10(st.nums.size + 1) * 0.6);     // long, well-known streets first
      if (num) {
        const hit = st.nums.get(num) || nearNum(st, num);
        if (hit) {
          const exact = hit.num.toLowerCase() === num;
          out.push({ ...base, name: `${st.name} ${hit.num}`, lat: hit.ll[0], lon: hit.ll[1], num: true,
            near: exact ? null : num, s: s + 3 + nsBonus(st.ti) - (exact ? 0 : 1) });
        } else out.push({ ...base, name: st.name, lat: st.ll[0], lon: st.ll[1], num: false, s: s + nsBonus(st.ti) + big - 1 });
      } else {
        out.push({ ...base, name: st.name, lat: st.ll[0], lon: st.ll[1], num: false, s: s + nsBonus(st.ti) + big });
      }
    }
    const all = num ? [...qw, fold(num)] : qw;
    for (const p of data.poi) {
      if (town !== null && p.ti !== town) continue;
      const parts = p.key.split(" | ");
      let s = 0;
      for (const k of parts) s = Math.max(s, score(all, k), num ? score(qw, k) - 1 : 0);
      if (s > 0) out.push({ name: p.name, full: townName(p.ti), lat: p.ll[0], lon: p.ll[1], ns: p.ti === 0, num: false, s: s + 0.3 + nsBonus(p.ti), poi: true });
    }
    if (!num) for (const t of data.towns) {
      const s = score(qw, t.key);
      if (s > 0) out.push({ name: t.name, full: "", lat: t.ll[0], lon: t.ll[1], ns: false, num: false, s: s + 0.5, town: true });
    }
    for (const st of stops()) {
      const s = score(all, st.key);
      if (s > 0) out.push({ name: st.name, full: "", lat: st.ll[0], lon: st.ll[1], ns: true, num: false, s: s - 0.2, stop: true });
    }
    out.sort((a, b) => b.s - a.s);
    const seen = new Set(), res = [];     // drop duplicates (same name and town)
    for (const r of out) {
      const k = r.name.toLowerCase() + "|" + r.full;
      if (seen.has(k)) continue;
      seen.add(k); res.push(r);
      if (res.length >= limit) break;
    }
    return res;
  }

  // ---------------------------------------------------------------- Nominatim fallback (only when nothing is found)
  let last = 0;
  async function nominatim(q) {
    const wait = 1100 - (Date.now() - last);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    const p = new URLSearchParams({ q: /novi\s*sad/i.test(q) ? q : q + ", Novi Sad", format: "jsonv2", limit: 5, countrycodes: "rs",
      viewbox: "19.60,45.42,20.10,45.12", bounded: 1, "accept-language": "sr-Latn", addressdetails: 1 });
    const r = await fetch("https://nominatim.openstreetmap.org/search?" + p);
    if (!r.ok) return [];
    return (await r.json()).map(x => {
      const a = x.address || {}, road = a.road || a.pedestrian || "", t = a.city || a.town || a.village || "";
      const name = road && a.house_number ? `${road} ${a.house_number}` : (x.name || x.display_name.split(",")[0]);
      return { name, full: t, lat: +x.lat, lon: +x.lon, ns: t === "Novi Sad", num: !!a.house_number };
    });
  }

  async function geocode(q) {
    const res = await local(q);
    if (res.length) return res;
    try { return await nominatim(q); } catch { return []; }
  }

  // ---------------------------------------------------------------- reverse: nearest house, place or stop
  function buildGrid() {
    grid = new Map();
    const put = (ll, v) => {
      const k = Math.floor(ll[0] * 500) + ":" + Math.floor(ll[1] * 350);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(v);
    };
    for (const st of data.streets) for (const v of st.nums.values()) put(v.ll, { name: `${st.name} ${v.num}`, ll: v.ll, w: 1 });
    for (const p of data.poi) put(p.ll, { name: p.name, ll: p.ll, w: 1.3 });
  }
  async function reverse(lat, lon) {
    await load();
    if (!grid) buildGrid();
    const gy = Math.floor(lat * 500), gx = Math.floor(lon * 350);
    let best = null, bd = Infinity;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      for (const v of grid.get((gy + dy) + ":" + (gx + dx)) || []) {
        const d = Planner.dist(lat, lon, v.ll[0], v.ll[1]) * v.w;
        if (d < bd) { bd = d; best = v; }
      }
    }
    if (best && bd < 150) return best.name;
    let s = null; bd = Infinity;
    for (const st of stops()) { const d = Planner.dist(lat, lon, st.ll[0], st.ll[1]); if (d < bd) { bd = d; s = st; } }
    return s && bd < 400 ? s.name : null;
  }

  return { geocode, local, reverse, load, fold };
})();
