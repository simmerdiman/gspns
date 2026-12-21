// Bus stops on the map: dots when zoomed in; a tap opens a card with the next buses (live times when known)
// and buttons to use the stop as the start or the destination.
"use strict";

window.Stops = (() => {
  const MIN_ZOOM = 15, HIT = 24;                      // px around a dot that count as a tap on it
  const canvas = L.canvas({ padding: 0.2 }), layer = L.layerGroup().addTo(map), box = $("stop-card");
  let cur = -1, timer = null, seq = 0, mark = null;

  const shown = () => net && !(window.Follow && Follow.active()) && (!phone() || View.cur === "pick") && map.getZoom() >= MIN_ZOOM;
  function draw() {
    layer.clearLayers();
    if (!shown()) return;
    const b = map.getBounds().pad(0.1), r = map.getZoom() >= 16 ? 6 : 4.5;
    for (let s = 0; s < net.n; s++) {
      if (net.stopPats[s].length && b.contains([net.lat[s], net.lon[s]]))
        L.circleMarker([net.lat[s], net.lon[s]], { renderer: canvas, interactive: false, radius: r, color: "#4f46e5", weight: 2.5, fillColor: "#fff", fillOpacity: 1 }).addTo(layer);
    }
  }
  map.on("moveend", draw);

  function hit(point) {
    if (!shown()) return -1;
    let best = -1, bd = HIT;
    const b = map.getBounds().pad(0.1);
    for (let s = 0; s < net.n; s++) {
      if (!net.stopPats[s].length || !b.contains([net.lat[s], net.lon[s]])) continue;
      const d = map.latLngToContainerPoint([net.lat[s], net.lon[s]]).distanceTo(point);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // next departures by the timetable, one row per line and direction
  function planned(s) {
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const now = (Date.now() - day) / 1000, { deps } = net.departures(day), rows = new Map();
    for (const [pi, i] of net.stopPats[s]) {
      const P = net.pats[pi];
      if (i >= P.stops.length - 1) continue;           // the bus ends here
      const head = P.head.split(" - ").at(-1), k = `${P.line}|${head}`;
      for (const d of deps[pi]) {
        const t = d + P.offs[i];
        if (t < now - 30 || t > now + 3 * 3600) continue;
        if (!rows.has(k)) rows.set(k, { line: P.line, head, times: [], exact: i === 0 });
        rows.get(k).times.push(t);
      }
    }
    const list = [...rows.values()];
    for (const r of list) { r.times = [...new Set(r.times)].sort((a, b) => a - b).slice(0, 3); r.sec = r.times[0] - now; }
    return list;
  }

  function merge(rows, buses) {
    const free = [...buses].sort((a, b) => a.s - b.s), at = Date.now();
    for (const r of rows) {
      const i = free.findIndex(b => Live.sameLine(r.line, b.l) && Live.sameHead(r.head, b.t));
      if (i < 0) continue;
      const b = free.splice(i, 1)[0];
      r.live = { sec: b.s, live: b.live, at }; r.sec = b.s;
    }
    for (const b of free) {                            // on the road but not in our timetable for this stop
      if (rows.some(r => Live.sameLine(r.line, b.l))) continue;
      rows.push({ line: b.l, head: b.t || "", times: [], sec: b.s, live: { sec: b.s, live: b.live, at } });
    }
    return rows;
  }

  function render(rows) {
    rows = rows.sort((a, b) => a.sec - b.sec).slice(0, 8);
    box.querySelector(".sc-rows").innerHTML = rows.map(r => {
      const when = r.live ? Live.badge(r.live).replace(/[()]/g, "") : r.sec < 3600 ? `${r.exact ? "" : "~"}${mins(Math.max(0, r.sec))} ${T("min")}` : `${r.exact ? "" : "~"}${fmt(r.times[0])}`;
      const later = r.times.slice(1).map(fmt).join(", ");
      return `<div class="sc-row">${lineChip(r.line)}<span class="h">${esc(r.head)}${later ? `<small>${T("alsoAt", { t: later })}</small>` : ""}</span><b>${when}</b></div>`;
    }).join("") || `<div class="sc-none">${T("noBuses")}</div>`;
  }

  async function refresh() {
    const s = cur, my = ++seq;
    if (s < 0) return;
    if (!Live.enabled()) { render(planned(s)); return; }
    const first = !box.dataset.ready;
    if (first) { render(planned(s)); box.dataset.ready = "1"; }       // the timetable at once, live times when they arrive
    const buses = await Live.at(s);
    if (my === seq && cur === s) render(merge(planned(s), buses));
  }

  function open(s) {
    map.closePopup();
    cur = s;
    delete box.dataset.ready;
    box.innerHTML = `<div class="sc-top"><b>🚏 ${esc(net.name[s])}</b><button type="button" class="sc-x" aria-label="${T("close")}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="sc-rows"></div><div class="sc-btns"><button type="button" data-to="from">${T("fromHere")}</button><button type="button" data-to="to">${T("toHere")}</button></div>`;
    box.hidden = false;
    document.body.classList.add("stop-open");
    const ll = [net.lat[s], net.lon[s]];
    if (mark) map.removeLayer(mark);
    mark = L.circleMarker(ll, { radius: 10, color: "#fff", weight: 3, fillColor: "#7c3aed", fillOpacity: 1, interactive: false }).addTo(map);
    refresh();
    map.panInside(ll, { paddingTopLeft: [40, 110], paddingBottomRight: [40, phone() ? box.offsetHeight + 40 : 40] });
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) refresh(); }, 20000);
  }
  function close() {
    if (cur < 0) return;
    cur = -1; seq++;
    clearInterval(timer);
    box.hidden = true;
    document.body.classList.remove("stop-open");
    if (mark) { map.removeLayer(mark); mark = null; }
  }

  box.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.to) setPlace(b.dataset.to, { name: net.name[cur], lat: net.lat[cur], lon: net.lon[cur] });
    close();
  });
  I18N.onChange(() => { if (cur >= 0) open(cur); });
  return { draw, hit, open, close };
})();
