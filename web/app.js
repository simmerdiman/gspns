"use strict";

const $ = id => document.getElementById(id);
const COLORS = ["#2f6fdd", "#d9480f", "#2b8a3e", "#ae3ec9", "#c92a2a", "#1098ad", "#e67700", "#5f3dc4"];
let net = null, status = null;
const place = { from: null, to: null, next: null };      // {name, lat, lon, gps?}
let lastPlan = null, selected = 0;

// ---------------------------------------------------------------- helpers
const fmt = s => { s = Math.round(s / 60) * 60; s = ((s % 86400) + 86400) % 86400; return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}`; };
const mins = s => Math.max(1, Math.round(s / 60));
const fmtDate = iso => iso.split("-").reverse().join(".");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmtDist = m => { const u = I18N.lang === "ru" ? ["м", "км"] : ["m", "km"]; return m < 1000 ? `${Math.round(m / 10) * 10} ${u[0]}` : `${(m / 1000).toFixed(1)} ${u[1]}`; };
const placeName = p => (p && p.gps ? T("myLoc") : p ? p.name : "");
function lineColor(line) {
  let h = 0;
  for (const c of line) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
let msgKey = null;
function msg(text, err) { msgKey = null; $("msg").textContent = text; $("msg").className = err ? "err" : ""; }

// ---------------------------------------------------------------- map
const phone = () => matchMedia("(max-width: 760px)").matches;
const map = L.map("map", { zoomControl: !phone(), attributionControl: false }).setView([45.2551, 19.8452], 13);   // phones zoom with two fingers
// map credits behind a small (i) button: tap to show / hide
const Credits = L.Control.extend({
  options: { position: "bottomleft" },
  onAdd() {
    const box = L.DomUtil.create("div", "credits");
    box.innerHTML = '<button type="button" aria-label="Map data">i</button><span></span>';
    L.DomEvent.disableClickPropagation(box);
    box.querySelector("button").onclick = () => box.classList.toggle("open");
    this._text = box.querySelector("span");
    return box;
  },
  setText(html) { this._text.innerHTML = html; },
});
const credits = new Credits().addTo(map);
credits.setText('© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>');
const routeLayer = L.layerGroup().addTo(map);
const pinLayer = L.layerGroup().addTo(map);
const pinIcon = ch => L.divIcon({ className: "pin", html: ch, iconSize: [26, 26], iconAnchor: [13, 24] });

// Base map: OpenFreeMap vector tiles (free, no key, no usage limits) drawn by MapLibre; labels in the
// interface language. Raster OSM tiles only if WebGL is not available.
const Base = (() => {
  let layer = null, key = "";
  const ATTR = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
  const styles = {};
  const label = () => I18N.lang === "ru"
    ? ["coalesce", ["get", "name:ru"], ["get", "name:latin"], ["get", "name"]]
    : I18N.lang === "en" ? ["coalesce", ["get", "name_en"], ["get", "name:latin"], ["get", "name"]]
      : ["coalesce", ["get", "name:latin"], ["get", "name"]];
  async function style(dark) {
    const url = `https://tiles.openfreemap.org/styles/${dark ? "dark" : "liberty"}`;
    if (!styles[url]) styles[url] = fetch(url).then(r => r.json());
    const s = structuredClone(await styles[url]);
    for (const l of s.layers) {
      const tf = l.layout && l.layout["text-field"];
      if (tf && JSON.stringify(tf).includes("name")) l.layout["text-field"] = label();
      if (l.id === "building-3d") l.layout = { ...(l.layout || {}), visibility: "none" };
    }
    return s;
  }
  let libs = null;          // MapLibre (1 MB) is loaded only when the map is really shown
  const script = src => new Promise((res, rej) => { const e = document.createElement("script"); e.src = src; e.onload = res; e.onerror = rej; document.head.append(e); });
  const loadLibs = () => libs || (libs = script("vendor/maplibre-gl.js?v=" + window.APPV).then(() => script("vendor/leaflet-maplibre-gl.js?v=" + window.APPV)).catch(() => {}));
  async function set() {
    await loadLibs();
    const dark = document.documentElement.dataset.theme === "dark";
    const k = `${dark}|${I18N.lang}`;
    if (k === key) return;
    key = k;
    let webgl = false;
    try { webgl = !!document.createElement("canvas").getContext("webgl2") || !!document.createElement("canvas").getContext("webgl"); } catch { /* none */ }
    if (!window.maplibregl || !L.maplibreGL || !webgl) {
      if (!layer) layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
      return;
    }
    try {
      const s = await style(dark);
      if (k !== key) return;
      if (layer && layer.getMaplibreMap) layer.getMaplibreMap().setStyle(s);
      else { if (layer) map.removeLayer(layer); layer = L.maplibreGL({ style: s, pixelRatio: Math.min(window.devicePixelRatio || 1, 2) }).addTo(map); credits.setText(ATTR); }
    } catch (e) {
      key = "";
      if (!layer) layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    }
  }
  async function webgl() {              // libraries loaded and WebGL works (navigator view, nav.js)
    await loadLibs();
    try { return !!window.maplibregl && !!(document.createElement("canvas").getContext("webgl2") || document.createElement("canvas").getContext("webgl")); } catch { return false; }
  }
  return { set, style, webgl };
})();

function drawPins() {
  pinLayer.clearLayers();
  if (place.from && !place.from.gps) L.marker([place.from.lat, place.from.lon], { icon: pinIcon("🟢") }).addTo(pinLayer).bindTooltip(`${T("from")}: ${place.from.name}`);
  const more = nextOn() && place.next;
  if (more) L.marker([place.next.lat, place.next.lon], { icon: pinIcon("📍") }).addTo(pinLayer).bindTooltip(placeName(place.next));
  if (place.to) L.marker([place.to.lat, place.to.lon], { icon: pinIcon(more ? "🟠" : "📍") }).addTo(pinLayer).bindTooltip(`${T("to")}: ${place.to.name}`);
}

map.on("click", e => {
  if (window.Follow && Follow.active()) return;
  if (phone() && View.cur !== "pick") return;          // on a phone points are chosen only in the map screen
  const stop = Stops.hit(e.containerPoint);
  if (stop >= 0) { map.closePopup(); Stops.open(stop); return; }
  Stops.close();
  const { lat, lng } = e.latlng;
  const div = document.createElement("div");
  div.className = "map-pick";
  const b1 = Object.assign(document.createElement("button"), { textContent: T("fromHere") });
  const b2 = Object.assign(document.createElement("button"), { textContent: T("toHere") });
  div.append(b1, b2);
  const pop = L.popup().setLatLng(e.latlng).setContent(div).openOn(map);
  const pick = which => {
    map.closePopup(pop);
    setPlace(which, { name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lon: lng });
    reverseName(which);
  };
  b1.onclick = () => pick("from");
  b2.onclick = () => pick("to");
});

async function reverseName(which) {
  const p = place[which];
  try {
    const name = await Geo.reverse(p.lat, p.lon);
    if (place[which] === p && name) { p.name = name; $(which).value = name; drawPins(); renderPick(); }
  } catch { /* keep coordinates */ }
}

// ---------------------------------------------------------------- live position
// watchPosition with high accuracy: the browser sends a fix every 1-2 s while the page is open.
const me = { pos: null, watchId: null, dot: null, ring: null, waiters: [], since: 0, denied: false };

function startWatch(asked) {
  if (me.watchId !== null || !navigator.geolocation || (me.denied && !asked)) return;
  me.since = Date.now();
  me.watchId = navigator.geolocation.watchPosition(onPos, err => {
    if (err.code === 1) {           // permission denied: no point in watching
      navigator.geolocation.clearWatch(me.watchId);
      me.watchId = null;
      me.denied = true;
      msg(T("geoDenied"), true);
    }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}

// GPS costs a lot of battery: it stays on during a trip and while my dot is on the visible map.
// On the other screens one good fix is enough, and nothing runs while the app is in the background.
const tripOn = () => !!window.Follow && Follow.active();
const mapShown = () => !phone() || View.cur === "route" || View.cur === "pick";
function restWatch() {
  if (me.watchId === null || tripOn() || (!document.hidden && mapShown())) return;
  if (!document.hidden && !(me.pos && me.pos.t >= me.since - 2000 && me.pos.acc <= 30) && Date.now() - me.since < 20000) return;
  navigator.geolocation.clearWatch(me.watchId);
  me.watchId = null;
}
setInterval(() => { restWatch(); syncCompass(); }, 5000);
document.addEventListener("visibilitychange", () => {
  syncCompass();
  if (document.hidden) restWatch();
  else if (tripOn() || mapShown() || (place.from && place.from.gps)) startWatch();
});

function onPos(p) {
  const c = p.coords;
  me.denied = false;
  const fix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy || 50, t: p.timestamp || Date.now(),
    speed: c.speed, heading: c.heading };
  // a much worse fix right after a good one is usually a cell/wifi jump: skip it
  if (me.pos && fix.acc > Math.max(60, me.pos.acc * 3) && fix.t - me.pos.t < 15000) return;
  const sm = smoothFix(fix);
  me.pos = sm;
  if (!me.dot) {
    const ll = [sm.lat, sm.lon];
    me.ring = L.circle(ll, { radius: sm.acc, color: "#4f46e5", weight: 1, fillOpacity: .12, interactive: false }).addTo(map);
    me.dot = L.marker(ll, { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: "me-mark", iconSize: [26, 26], iconAnchor: [13, 13],
      html: '<div class="me-dot"><svg viewBox="0 0 24 24"><path d="M12 4.5 18 19l-6-3.6L6 19z"/></svg></div>' }) }).addTo(map);
  } else glideTo(sm);
  setHeading(sm);
  if (place.from && place.from.gps) { place.from.lat = sm.lat; place.from.lon = sm.lon; }
  me.waiters.splice(0).forEach(f => f(sm));
  if (window.Follow) Follow.onPos(sm);
  restWatch();
}

// Smoothing: a simple Kalman filter per coordinate. Each fix moves the estimate by its weight:
// precise fixes count more, vague ones less; how far we may have moved since the last fix grows with speed and time.
// No snapping to the route - a detour shows as it is.
const kf = { lat: null, lon: null, P: 0, t: 0 };
function smoothFix(fix) {
  if (kf.lat === null || fix.t - kf.t > 30000 || fix.t < kf.t) {
    Object.assign(kf, { lat: fix.lat, lon: fix.lon, P: fix.acc * fix.acc, t: fix.t });
    return fix;
  }
  const dt = Math.max(0.2, (fix.t - kf.t) / 1000);
  // m/s: with a known speed trust it (standing still = the dot stays put), unknown = walking pace with a margin
  const v = fix.speed != null && fix.speed >= 0 ? fix.speed + 0.5 : 3.5;
  kf.P += dt * v * v;                                       // uncertainty grows while we move
  const K = kf.P / (kf.P + fix.acc * fix.acc);              // 0..1: how much to trust the new fix
  kf.lat += K * (fix.lat - kf.lat);
  kf.lon += K * (fix.lon - kf.lon);
  kf.P *= 1 - K;
  kf.t = fix.t;
  return { ...fix, lat: kf.lat, lon: kf.lon, acc: Math.max(3, Math.sqrt(kf.P)), raw: fix };
}

// direction arrow: the phone's own heading when moving, else the bearing of the last few metres; a plain dot when standing
let headFrom = null, dirAt = 0, rot = 0;
function turnDot(h) {
  const el = me.dot && me.dot.getElement() && me.dot.getElement().querySelector(".me-dot");
  if (!el) return;
  if (h === null) { el.classList.remove("dir"); return; }
  dirAt = Date.now();
  rot += Compass.diff(h, rot);                              // the short way round
  el.classList.add("dir");
  el.style.transform = `rotate(${rot}deg)`;
}
// compass on the flat map: only while the map is on the screen, about 4 turns a second and not for hand tremble
const flatMap = () => phone() && mapShown() && !document.hidden && !tripOn();
function syncCompass() {
  if (!window.Compass || tripOn() || !phone()) return;
  if (!flatMap()) Compass.stop();
  else if (!Compass.needsTap()) Compass.request();          // iPhone: allowed earlier (in a trip or by the locate button)
  if (Date.now() - dirAt > 6000) turnDot(null);             // direction unknown: a plain dot
}
let turnAt = 0;
window.addEventListener("compass", e => {
  const now = Date.now();
  if (now - turnAt < 250 || !flatMap()) return;
  if (now - dirAt < 3000 && Math.abs(Compass.diff(e.detail, rot)) < 5) { dirAt = now; return; }
  turnAt = now;
  turnDot(e.detail);
});
function setHeading(p) {
  const raw = p.raw || p;
  let h = null;
  if (raw.heading != null && !isNaN(raw.heading) && raw.speed > 0.8) h = raw.heading;
  else if (headFrom && Planner.dist(headFrom.lat, headFrom.lon, p.lat, p.lon) > 8 && (raw.speed == null || raw.speed > 0.8)) {
    const K = Math.cos(p.lat * Math.PI / 180);
    h = (Math.atan2((p.lon - headFrom.lon) * K, p.lat - headFrom.lat) * 180 / Math.PI + 360) % 360;
  }
  if (!headFrom || Planner.dist(headFrom.lat, headFrom.lon, p.lat, p.lon) > 8) headFrom = { lat: p.lat, lon: p.lon };
  if (raw.speed != null && raw.speed < 0.5) h = null;      // standing still
  if (window.Compass && Compass.heading() !== null && !(raw.speed > 3)) return;      // on foot the compass knows better
  if (h !== null) turnDot(h);
  else if (raw.speed != null && raw.speed < 0.5) turnDot(null);
}

// the dot glides to the new position instead of jumping (about a second, like a navigator)
let glide = null;
function glideTo(p) {
  const from = me.dot.getLatLng(), to = L.latLng(p.lat, p.lon), r0 = me.ring.getRadius(), t0 = performance.now(), D = 900;
  if (glide) cancelAnimationFrame(glide);
  if (window.Nav && Nav.active()) { glide = null; me.dot.setLatLng(to); me.ring.setLatLng(to).setRadius(p.acc); return; }     // this map is hidden now
  const step = now => {
    const k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3);
    const ll = L.latLng(from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e);
    me.dot.setLatLng(ll);
    me.ring.setLatLng(ll).setRadius(r0 + (p.acc - r0) * e);
    glide = k < 1 ? requestAnimationFrame(step) : null;
  };
  glide = requestAnimationFrame(step);
}

function waitFix(ms) {
  if (me.pos && Date.now() - me.pos.t < 60000) return Promise.resolve(me.pos);
  startWatch(ms > 1);
  return new Promise(res => {
    me.waiters.push(res);
    setTimeout(() => res(me.pos), ms);
  });
}

function useGps() {
  startWatch(true);
  setPlace("from", { name: T("myLoc"), gps: true, lat: me.pos ? me.pos.lat : 0, lon: me.pos ? me.pos.lon : 0 });
}

$("gps").onclick = () => useGps();
$("d-map").onclick = () => {        // choose the points on the map
  if (!phone()) { fitAll(); return; }
  View.set("pick");
};
$("pick-back").onclick = () => View.set("search");
$("pick-go").onclick = () => search();
function renderPick() {
  const row = (c, p, k) => `<div class="pp"><i style="background:${c}"></i><span>${p ? esc(placeName(p)) : `<em>${T(k)}</em>`}</span></div>`;
  $("pick-places").innerHTML = row("#22c55e", place.from, "from") + row(nextOn() ? "#f59f00" : "#ef4444", place.to, "to") + (nextOn() && place.next ? row("#ef4444", place.next, "to") : "");
  $("pick-go").disabled = !(place.from && place.to);
}
$("me").onclick = () => {
  startWatch(true);
  if (window.Compass && phone()) Compass.request();          // iPhone asks for the compass only after a tap
  if (window.Follow && Follow.active()) Follow.recenter();
  if (me.pos) map.setView([me.pos.lat, me.pos.lon], Math.max(map.getZoom(), 16));
  else waitFix(10000).then(p => p && map.setView([p.lat, p.lon], 16));
};

// ---------------------------------------------------------------- address fields + suggestions
function setPlace(which, p) {
  place[which] = p;
  $(which).value = placeName(p);
  clrSync(which);
  hideSugg(which);
  drawPins();
  renderPick();
  if (which !== "from" && window.Saved) Saved.updateStar();
}
function hideSugg(which) { $(which + "-sugg").style.display = "none"; }

// (x) inside a field: shown when the field has text, clears it and opens the favourites / recent list
const clrSync = which => $(which).parentNode.classList.toggle("filled", !!$(which).value);
document.querySelectorAll(".clr").forEach(btn => {
  btn.addEventListener("mousedown", e => e.preventDefault());
  btn.addEventListener("click", () => {
    const which = btn.dataset.for;
    place[which] = null;
    $(which).value = "";
    clrSync(which);
    if (which === "next") { setNext(false); drawPins(); return; }
    drawPins();
    if (which !== "from" && window.Saved) Saved.updateStar();
    $(which).focus();
    if (window.Saved) Saved.suggest(which);
  });
});

// one more place after the first destination: an extra field under "to"
const nextOn = () => $("form").classList.contains("has-next");
function setNext(on, p) {
  $("form").classList.toggle("has-next", on);
  if (!on || p) { place.next = p || null; $("next").value = placeName(p); }
  hideSugg("next");
  drawPins();
  if (window.Saved) Saved.updateStar();
}
$("next-add").onclick = () => { setNext(true); $("next").focus(); };

const describe = r => r.stop ? `🚏 ${T("busStop")}` : [r.near ? T("nearNum", { n: r.near }) : "", r.full].filter(Boolean).join(" · ");

async function geocode(which) {
  const q = $(which).value.trim();
  if (!q) return null;
  if (place[which] && placeName(place[which]) === q) return place[which];
  msg(T("searching"));
  let res;
  try {
    res = await Geo.geocode(q);
  } catch (e) { msg(T("geoFail", { e: e.message }), true); return null; }
  if (!res.length) { msg(T("notFound", { q }), true); return null; }
  const exactNS = res.filter(r => r.ns && r.num && !r.near);
  if (res.length === 1 || exactNS.length === 1) {
    const r = res.length === 1 ? res[0] : exactNS[0];
    setPlace(which, r); msg(""); return r;
  }
  showSugg(which, res.map(r => ({ ...r, sub: describe(r) })));
  msg(T("pickOne"));
  return null;
}

// Suggestion list: scrolls with a finger; an item is chosen only by a tap (no movement), never by a swipe.
function showSugg(which, list) {
  const ul = $(which + "-sugg");
  ul.innerHTML = "";
  for (const r of list) {
    const li = document.createElement("li");
    if (r.title) { li.className = "title"; li.textContent = r.title; ul.append(li); continue; }
    li.innerHTML = `${r.icon ? `<span class="ic">${r.icon}</span>` : ""}<span class="tx">${esc(r.label || placeName(r))}<small>${esc(r.sub ?? r.full ?? "")}</small></span>`;
    li.addEventListener("click", () => {
      if (r.gps) useGps(); else setPlace(which, { name: r.name, lat: r.lat, lon: r.lon });
      msg("");
      hideSugg(which);
      $(which).blur();
    });
    ul.append(li);
  }
  ul.scrollTop = 0;
  ul.style.display = list.length ? "block" : "none";
}

let typeTimer = null, typeSeq = 0;
async function liveSuggest(which) {
  const q = $(which).value.trim();
  const seq = ++typeSeq;
  if (q.length < 2) { if (!q && window.Saved) Saved.suggest(which); else hideSugg(which); return; }
  try {
    const res = await Geo.local(q, 12);
    if (seq !== typeSeq || document.activeElement !== $(which)) return;
    showSugg(which, res.map(r => ({ ...r, sub: describe(r) })));
  } catch { /* places.json not loaded yet */ }
}

for (const which of ["from", "to", "next"]) {
  const inp = $(which), ul = $(which + "-sugg");
  inp.addEventListener("input", () => {
    place[which] = null;
    clrSync(which);
    if (which !== "from" && window.Saved) Saved.updateStar();
    clearTimeout(typeTimer);
    typeTimer = setTimeout(() => liveSuggest(which), 80);
  });
  inp.addEventListener("focus", () => { if (!inp.value.trim() && window.Saved) Saved.suggest(which); else if (!place[which]) liveSuggest(which); });
  // keep the list while the finger/mouse is on it (scrolling it blurs nothing on desktop, but may on phones)
  ul.addEventListener("mousedown", e => e.preventDefault());
  inp.addEventListener("keydown", e => {
    if (e.key === "Escape") hideSugg(which);
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (ul.style.display === "block" && ul.querySelector("li:not(.title)")) ul.querySelector("li:not(.title)").click();
    else { hideSugg(which); inp.blur(); search(); }
  });
}
// a tap anywhere outside a field and its list closes the list
document.addEventListener("pointerdown", e => {
  for (const which of ["from", "to", "next"]) {
    if (!e.target.closest(`#${which}, #${which}-sugg`)) hideSugg(which);
  }
});

function swapPlaces(x, y) {
  [place[x], place[y]] = [place[y], place[x]];
  [$(x).value, $(y).value] = [$(y).value, $(x).value];
  clrSync(x); clrSync(y);
  drawPins();
  if (window.Saved) Saved.updateStar();
}
$("swap").onclick = () => swapPlaces("from", "to");

// three rows: drag a row by its handle; the others make room
{
  const ROWS = ["from", "to", "next"], field = w => $(w).closest(".field");
  let drag = null;
  function move(a, b) {
    if (a === b) return;
    const list = ROWS.map(w => ({ p: place[w], v: $(w).value }));
    list.splice(b, 0, list.splice(a, 1)[0]);
    ROWS.forEach((w, i) => { place[w] = list[i].p; $(w).value = list[i].v; clrSync(w); });
    drawPins();
    renderPick();
    if (window.Saved) Saved.updateStar();
  }
  const end = done => {
    if (!drag) return;
    const { i, to } = drag;
    drag = null;
    $("form").classList.remove("dragging");
    ROWS.forEach(w => { field(w).style.transform = ""; field(w).classList.remove("held"); });
    if (done) move(i, to);
  };
  document.querySelectorAll(".grip-btn").forEach(g => {
    const i = ROWS.indexOf(g.dataset.row);
    g.addEventListener("pointerdown", e => {
      if (drag) return;
      e.preventDefault();
      if (ROWS.includes(document.activeElement.id)) document.activeElement.blur();
      ROWS.forEach(hideSugg);
      const tops = ROWS.map(w => field(w).offsetTop);
      drag = { i, to: i, y: e.clientY, tops, pitch: tops[1] - tops[0] };
      g.setPointerCapture(e.pointerId);
      $("form").classList.add("dragging");
      field(ROWS[i]).classList.add("held");
    });
    g.addEventListener("pointermove", e => {
      if (!drag || drag.i !== i) return;
      const { tops, pitch } = drag, dy = Math.max(tops[0] - tops[i], Math.min(tops[2] - tops[i], e.clientY - drag.y));
      drag.to = Math.max(0, Math.min(2, Math.round(i + dy / pitch)));
      ROWS.forEach((w, k) => {
        const shift = k === i ? dy : k > i && k <= drag.to ? -pitch : k < i && k >= drag.to ? pitch : 0;
        field(w).style.transform = shift ? `translateY(${shift}px)` : "";
      });
    });
    g.addEventListener("pointerup", () => end(true));
    g.addEventListener("pointercancel", () => end(false));
    g.addEventListener("keydown", e => {
      const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      if (!d || i + d < 0 || i + d > 2) return;
      e.preventDefault();
      move(i, i + d);
      document.querySelector(`.grip-btn[data-row="${ROWS[i + d]}"]`).focus();
    });
  });
}

// departure time: the phone's own picker lies invisibly over the button; empty = now
function whenSync() {
  const v = $("when").value, d = v ? new Date(v) : null;
  $("when-mode").value = v ? "dep" : "now";
  $("when-tool").classList.toggle("set", !!v);
  if (!v) { $("when-txt").textContent = T("now"); return; }
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  const day = days === 0 ? T("today") : days === 1 ? T("tomorrow") : d.toLocaleDateString(I18N.locale, { day: "2-digit", month: "2-digit" });
  $("when-txt").textContent = `${day}, ${v.slice(11, 16)}`;
}
$("when").addEventListener("input", whenSync);
$("when").addEventListener("change", whenSync);
$("when").addEventListener("click", () => { try { $("when").showPicker(); } catch { /* the browser opens it itself */ } });
$("when-x").onclick = () => { $("when").value = ""; whenSync(); };

$("form").onsubmit = ev => { ev.preventDefault(); for (const w of ["from", "to", "next"]) hideSugg(w); document.activeElement.blur(); search(); };

// ---------------------------------------------------------------- search
// silent = automatic refresh: same places, new "now", keep the selected option and the map view.
async function search(silent = false) {
  if (!net) { if (!silent) msg(T("loadingTT")); return; }
  if (!silent && !place.from && !$("from").value.trim()) useGps();
  let from = place.from || (silent ? null : await geocode("from"));
  if (!from) return;
  if (from.gps) {
    if (!silent) msg(T("locating"));
    const fix = await waitFix(silent ? 1 : 12000);
    if (!fix) { if (!silent) msg(T("noFix"), true); return; }
    from.lat = fix.lat; from.lon = fix.lon;
  }
  const to = place.to || (silent ? null : await geocode("to"));
  if (!to) { if (!silent && !$("to").value.trim()) msg(T("needTo"), true); return; }
  let next = null;
  if (nextOn()) {
    if (!silent && !$("next").value.trim()) setNext(false);             // left empty: a normal trip
    else if (!(next = place.next || (silent ? null : await geocode("next")))) return;
  }
  for (const p of [to, next]) {                                         // "my location" moved to the end
    if (!p || !p.gps) continue;
    const fix = await waitFix(silent ? 1 : 12000);
    if (!fix) { if (!silent) msg(T("noFix"), true); return; }
    p.lat = fix.lat; p.lon = fix.lon;
  }
  const when = $("when-mode").value === "dep" && $("when").value ? new Date($("when").value) : new Date();
  if (!silent) { msg(T("routing")); await new Promise(r => setTimeout(r, 10)); }
  const prevKey = !lastPlan ? null : selected < 0 ? "walk" : lastPlan.journeys[selected] ? journeyKey(lastPlan.journeys[selected]) : null;
  const plan = net.plan({ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon }, when);
  plan.from = { ...from }; plan.to = { ...to };
  plan.next = next ? { to: { ...next } } : null;                        // the second part starts from the first destination
  groupJourneys(plan);
  lastPlan = plan;
  streetWalks(plan);
  if (next) plan.journeys.length = Math.min(3, plan.journeys.length);       // keep the second part in sight
  selected = 0;
  if (silent && prevKey) reselect(prevKey);
  render();
  planMsg();
  if (!silent) {
    if (window.Saved) Saved.remember(from, to, next);
    if (phone() && (plan.journeys.length || plan.walk.sec <= 45 * 60)) View.set("results");
    fitAll();
  }
  if (!plan._walked && window.Walk) Walk.load().then(() => {      // first search: street network still loading
    if (lastPlan !== plan) return;
    const key = selected < 0 ? "walk" : plan.journeys[selected] ? journeyKey(plan.journeys[selected]) : null;
    if (streetWalks(plan)) { reselect(key); render(); }
  }).catch(() => {});
}
// the way on from the first destination, as if one left right after arriving; the real bus is chosen by nextStage()
function secondPart(plan) {
  const j = currentJourney(), n = plan.next, at = j.arrive;
  if (!n.plan || n.at !== at) {
    const p = net.plan({ lat: plan.to.lat, lon: plan.to.lon }, { lat: n.to.lat, lon: n.to.lon }, new Date(+plan.date + at * 1000));
    p.from = plan.to; p.to = n.to;
    groupJourneys(p);
    streetWalks(p);
    n.plan = p; n.at = at;
  }
  const p = n.plan, b = p.journeys[0];
  const walk = p.walk.sec <= 45 * 60 && (!b || p.walk.sec <= b.arrive - at);
  if (!b && !walk) return null;
  const sec = walk ? p.walk.sec : b.arrive - b.depart;
  return { walk, sec, j: b, total: j.arrive - j.depart + sec };
}
function secondHtml(plan) {
  const s = secondPart(plan);
  const how = !s ? T("noRoute") : s.walk ? `🚶 ${T("onFoot")}` : s.j.legs.filter(l => l.type === "ride").map(lineChips).join(" › ");
  const next = s && !s.walk ? [s.j.legs.find(l => l.type === "ride").dep, ...(s.j.more || [])].map(t => fmt(t)).join(", ") : "";
  return `<div class="part">${T("partNext", { p: `<b>${esc(placeName(plan.next.to))}</b>` })}</div>
    <div class="second"><div class="top"><span class="chips">${how}</span>${s ? `<span class="dur">${mins(s.sec)} ${T("min")}</span>` : ""}</div>
    ${next ? `<div class="more">${T("nearest", { t: next })}</div><small>${T("partNote")}</small>` : ""}</div>
    ${s ? `<div class="via-total">${T("viaTotal", { m: mins(s.total) })}</div>` : ""}`;
}
// done at the first destination: search again from here and now
function nextStage(at, to) {
  setNext(false);
  $("when").value = ""; whenSync();
  if (me.pos && Date.now() - me.pos.t < 60000) useGps(); else setPlace("from", { ...at });
  setPlace("to", { ...to });
  search();
}

function reselect(key) {
  if (key === "walk") { selected = -1; return; }
  const i = lastPlan.journeys.findIndex(j => journeyKey(j) === key);
  selected = i >= 0 ? i : 0;
}

// walking legs along real streets and footpaths (walk.js); times follow the real walking distance
const WALK_SPEED = 1.25;      // m/s, same as the planner
function streetWalks(plan) {
  if (!window.Walk || !Walk.ready() || plan._walked) return false;
  plan._walked = true;
  for (const j of plan.journeys) {
    for (const l of j.legs) {
      if (l.type !== "walk") continue;
      const r = Walk.route(pt(l.from, plan), pt(l.to, plan));
      if (r && r.m < Math.max(2500, l.m * 4)) { l.path = r.path; l.realM = r.m; l.sec = Math.round(r.m / WALK_SPEED); }
    }
    retime(j);
  }
  plan.journeys.sort((a, b) => a.arrive - b.arrive || a.rides - b.rides);
  const crow = Planner.dist(plan.from.lat, plan.from.lon, plan.to.lat, plan.to.lon);
  if (crow < 6000) {
    const r = Walk.route([plan.from.lat, plan.from.lon], [plan.to.lat, plan.to.lon]);
    if (r) plan.walk = { sec: Math.round(r.m / WALK_SPEED), m: r.m, path: r.path, real: true };
  }
  return true;
}
// same rule as the planner: the first bus is fixed, walks before it end at its departure, walks after it follow
function retime(j) {
  const legs = j.legs, i0 = legs.findIndex(l => l.type === "ride");
  if (i0 < 0) return;
  let t = legs[i0].dep;
  for (let i = i0 - 1; i >= 0; i--) { legs[i].end = t; t -= legs[i].sec; legs[i].start = t; }
  j.depart = t;
  t = legs[i0].dep;
  for (const l of legs.slice(i0)) {
    if (l.type === "ride") { t = l.arr; continue; }
    l.start = t; t += l.sec; l.end = t;
  }
  j.arrive = t;
}
const journeyKey = j => j.legs.filter(l => l.type === "ride").map(l => `${l.p}@${l.start}`).join(",");

function planMsg() {
  if (!lastPlan) return;
  const n = lastPlan.journeys.length;
  const time = new Date().toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit" });
  msg(n ? T("planInfo", { day: T("day" + lastPlan.dayType), from: fmtDate(lastPlan.validFrom), time }) : T("noRoute"), !n);
}

// "Now" results follow the clock while they are on the screen, and whenever the app comes back to it
setInterval(() => {
  if (document.hidden || !lastPlan || (phone() && (View.cur === "search" || View.cur === "pick")) || $("when-mode").value !== "now" || (window.Follow && Follow.active())) return;
  search(true);
}, 30000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && lastPlan && $("when-mode").value === "now" && !(window.Follow && Follow.active())) search(true);
});

function stopName(s, plan) {
  plan = plan || lastPlan;
  return s === "orig" ? placeName(plan.from) : s === "dest" ? placeName(plan.to) : net.name[s];
}

function render() {
  const box = $("results");
  box.innerHTML = "";
  if (!lastPlan) return;
  const { journeys, walk } = lastPlan;
  const now = Date.now() / 1000 - (+lastPlan.date) / 1000;
  if (lastPlan.next) box.insertAdjacentHTML("beforeend", `<div class="part">${T("partTo", { p: `<b>${esc(placeName(lastPlan.to))}</b>` })}</div>`);
  journeys.forEach((j, idx) => {
    const div = document.createElement("div");
    div.className = "opt" + (idx === selected ? " sel" : "");
    const rides = j.legs.filter(l => l.type === "ride");
    const walkMin = j.legs.filter(l => l.type === "walk").reduce((a, l) => a + l.sec, 0);
    const chips = rides.map(lineChips).join(" › ");
    const tr = rides.length - 1;
    const leave = j.depart - now;
    div.innerHTML = `<div class="top"><span class="times">${fmt(j.depart)} → ${fmt(j.arrive)}</span>
      <span class="dur">${mins(j.arrive - j.depart)} ${T("min")}</span></div>
      <div class="chips">${chips} <span>· ${tr ? `${tr} ${I18N.plural(tr, "transfers")}` : T("direct")} · ${T("walkMin", { m: mins(walkMin) })}</span>
      <span class="leave" data-j="${idx}">${leave > 0 && leave < 3600 && $("when-mode").value === "now" ? T("inMin", { m: mins(leave) }) : ""}</span></div>
      ${j.more && j.more.length ? `<div class="more">${T("alsoAt", { t: j.more.map(t => fmt(t)).join(", ") })}</div>` : ""}
      <div class="legs">${j.legs.map(l => legHtml(l)).join("")}
        <button type="button" class="go-btn">${T("go")}</button></div>`;
    div.onclick = () => {
      if (phone()) { selected = idx; render(); View.set("route"); return; }
      if (selected !== idx) { selected = idx; render(); fitAll(); }
    };
    div.querySelector(".go-btn").onclick = ev => { ev.stopPropagation(); Follow.start(j, lastPlan); };
    box.append(div);
  });
  if (walk.sec <= 45 * 60) {
    const div = document.createElement("div");
    div.className = "opt walk-opt" + (selected < 0 ? " sel" : "");
    div.innerHTML = `<div class="top"><span class="times">🚶 ${T("onFoot")}</span><span class="dur">${mins(walk.sec)} ${T("min")}</span></div>
      <div class="chips">${walk.real ? fmtDist(walk.m) : T("walkNote", { km: (walk.m / 1000).toFixed(1) })}</div>`;
    div.onclick = () => {
      if (phone()) { selected = -1; render(); View.set("route"); return; }
      if (selected !== -1) { selected = -1; render(); fitAll(); }
    };
    box.append(div);
  }
  if (selected < 0 && walk.sec > 45 * 60) selected = 0;
  if (lastPlan.next && currentJourney()) box.insertAdjacentHTML("beforeend", secondHtml(lastPlan));
  drawJourney(currentJourney());
  renderHead();
  renderRoute();
  liveCards();
}
const currentJourney = () => !lastPlan ? null : selected < 0
  ? { legs: [{ type: "walk", from: "orig", to: "dest", path: lastPlan.walk.path, start: lastPlan.t0, sec: lastPlan.walk.sec, m: lastPlan.walk.m, realM: lastPlan.walk.real ? lastPlan.walk.m : undefined }],
      depart: lastPlan.t0, arrive: lastPlan.t0 + lastPlan.walk.sec, walkOnly: true }
  : lastPlan.journeys[selected];

// ---------------------------------------------------------------- phone screens: search -> options -> route on the map (-> follow)
const View = {
  cur: "search",
  set(v) {
    this.cur = v;
    document.body.classList.remove("v-search", "v-results", "v-route", "v-pick");
    if (v === "pick") { routeLayer.clearLayers(); renderPick(); }
    document.body.classList.add("v-" + v);
    if (v !== "search") for (const w of ["from", "to", "next"]) hideSugg(w);
    Stops.close();
    if (mapShown()) startWatch(); else restWatch();
    syncCompass();
    if (window.Saved) Saved.closeHist && Saved.closeHist();
    renderRoute();
    setTimeout(() => {
      map.invalidateSize();
      Stops.draw();
      if (v === "route") fitAll();
      if (v === "pick") {
        const pins = []; pinLayer.eachLayer(l => pins.push(l.getLatLng()));
        if (pins.length) map.fitBounds(L.latLngBounds(pins), { padding: [80, 140], maxZoom: 16 });
        else if (me.pos) map.setView([me.pos.lat, me.pos.lon], 15);
      }
    }, 30);
  },
};
document.body.classList.add("v-search");
$("res-back").onclick = () => View.set("search");
$("route-back").onclick = () => View.set("results");

function renderHead() {
  if (!lastPlan) return;
  $("rh-route").textContent = [lastPlan.from, lastPlan.to, lastPlan.next && lastPlan.next.to].filter(Boolean).map(placeName).join(" → ");
  $("rh-when").textContent = $("when-mode").value === "now" ? T("now") : $("when-txt").textContent;
}

function renderRoute() {
  const j = currentJourney();
  if (!j) return;
  const rides = j.legs.filter(l => l.type === "ride");
  const tr = rides.length - 1;
  $("route-sum").innerHTML = j.walkOnly
    ? `<div class="rs-times">🚶 ${T("onFoot")} · ${mins(j.legs[0].sec)} ${T("min")}</div><div class="rs-sub">${fmtDist(j.legs[0].realM ?? j.legs[0].m)}</div>`
    : `<div class="rs-times">${fmt(j.depart)} → ${fmt(j.arrive)} <span>${mins(j.arrive - j.depart)} ${T("min")}</span></div>
       <div class="rs-sub">${rides.map(lineChips).join(" › ")} · ${tr ? `${tr} ${I18N.plural(tr, "transfers")}` : T("direct")}</div>`;
  $("route-legs").innerHTML = (j.walkOnly ? "" : j.legs.map(l => legHtml(l)).join("")) + (lastPlan.next ? secondHtml(lastPlan) : "");
  liveRoute(j);
  $("route-go").hidden = !!j.walkOnly && !lastPlan.next;
  $("route-go").textContent = T(j.walkOnly ? "onward" : "go");
  requestAnimationFrame(() => {
    document.documentElement.style.setProperty("--route-h", $("route-sheet").offsetHeight + "px");
  });
}
$("route-go").onclick = () => { const j = currentJourney(); if (!j) return; if (!j.walkOnly) Follow.start(j, lastPlan); else if (lastPlan.next) nextStage(lastPlan.to, lastPlan.next.to); };

// ---------------------------------------------------------------- live arrivals (live.js)
// options: the first bus of each option; route view: every bus of the chosen option
function liveCards() {
  if (!window.Live || !Live.enabled() || !lastPlan || $("when-mode").value !== "now") return;
  const plan = lastPlan;
  plan.journeys.forEach((j, idx) => {
    const first = j.legs.find(l => l.type === "ride");
    Live.forLeg(first, plan).then(r => {
      const el = document.querySelector(`.leave[data-j="${idx}"]`);
      if (r && el && lastPlan === plan) el.innerHTML = Live.badge(r);
    });
  });
}
function liveRoute(j) {
  if (!window.Live || !Live.enabled() || !lastPlan || j.walkOnly || $("when-mode").value !== "now") return;
  const plan = lastPlan, rows = () => [...$("route-legs").querySelectorAll(".leg.ride .d")];
  j.legs.filter(l => l.type === "ride").forEach((l, i) => Live.forLeg(l, plan).then(r => {
    const row = rows()[i];
    if (r && row && lastPlan === plan && !row.querySelector(".live")) row.insertAdjacentHTML("beforeend", " " + Live.badge(r));
  }));
}

const lineChip = line => `<span class="chip" style="background:${lineColor(line)}">${esc(line)}</span>`;
// a ride leg may be served by several lines ("any of 8 / 1 / 4"): same stops from boarding to exit
const legLines = l => l.alt || [net.pats[l.p].line];
const lineChips = l => legLines(l).map(lineChip).join('<span class="or">/</span>');

// Journeys that ride through exactly the same stops (whatever the line) become one option:
// the earliest one is shown, the other lines and later departures are listed with it.
function groupJourneys(plan) {
  const chain = j => j.legs.filter(l => l.type === "ride").map(l => net.pats[l.p].stops.slice(l.from, l.to + 1).join(",")).join("|");
  const groups = new Map();
  for (const j of plan.journeys) {
    const k = chain(j);
    if (!groups.has(k)) { groups.set(k, { rep: j, others: [] }); continue; }
    groups.get(k).others.push(j);
  }
  plan.journeys = [...groups.values()].map(({ rep, others }) => {
    const rides = rep.legs.filter(l => l.type === "ride");
    rides.forEach((l, i) => {
      const lines = [net.pats[l.p].line];
      for (const o of others) { const x = net.pats[o.legs.filter(q => q.type === "ride")[i].p].line; if (!lines.includes(x)) lines.push(x); }
      if (lines.length > 1) l.alt = lines;
    });
    rep.more = others.map(o => o.legs.find(q => q.type === "ride").dep).sort((a, b) => a - b).slice(0, 3);
    return rep;
  }).slice(0, 5);
}

// compact legs: a walk is one short line, a ride is one line with boarding and exit times
function legHtml(l, plan) {
  if (l.type === "walk") {
    return `<div class="leg walk"><span class="t">${fmt(l.start)}</span><span class="d">🚶 ${mins(l.sec)} ${T("min")} · ${fmtDist(l.realM ?? l.m * 1.3)}${l.to === "dest" ? ` · ${T("toDestLeg")}` : ""}</span></div>`;
  }
  const P = net.pats[l.p];
  const exact = l.from === 0;
  const head = P.head.split(" - ").at(-1);
  return `<div class="leg ride"><span class="t"><span class="${exact ? "" : "approx"}">${exact ? "" : "~"}${fmt(l.dep)}</span><span class="approx">~${fmt(l.arr)}</span></span>
    <span class="d">${lineChips(l)} ${esc(net.name[P.stops[l.from]])} → <b>${esc(net.name[P.stops[l.to]])}</b>
    <small>${T("dirTo", { h: esc(head) })} · ${T("stopsN", { n: l.to - l.from })}</small></span></div>`;
}

// GSP writes names in capitals: "BULEVAR OSLOBOĐENJA" -> "Bulevar Oslobođenja" (shorter, easier to read)
function niceName(s) {
  return s.toLocaleLowerCase("sr-Latn").replace(/(^|[\s\-(.\/"„])(\p{L})/gu, (m, a, c) => a + c.toLocaleUpperCase("sr-Latn"))
    .replace(/(?<![\p{L}])(i{1,3}|iv|v|vi{1,3}|ix|x)(?![\p{L}])/giu, m => m.toUpperCase()).replace(/\b(Nis|Ns|Gsp|Jgsp)\b/g, m => m.toUpperCase());
}

// where each stop of a pattern lies on its route line: segment index, position on it, distance along the line.
// Matched in travel order; a stop takes the first place the line passes it (not a later pass back along the same street).
function stopProj(P) {
  if (P._proj) return P._proj;
  const K = Math.cos(45.25 * Math.PI / 180), S = P.shape;
  const arc = [0];
  for (let i = 1; i < S.length; i++) arc.push(arc[i - 1] + Planner.dist(S[i - 1][0], S[i - 1][1], S[i][0], S[i][1]));
  let last = 0;
  P._proj = P.stops.map(s => {
    const px = net.lon[s] * K, py = net.lat[s];
    let best = null;
    for (let i = last; i < S.length - 1; i++) {
      const ax = S[i][1] * K, ay = S[i][0], vx = S[i + 1][1] * K - ax, vy = S[i + 1][0] - ay, L2 = vx * vx + vy * vy;
      const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L2)) : 0;
      const d = Math.hypot(px - ax - t * vx, py - ay - t * vy) * 111320;
      if (!best || d < best.d) best = { i, t, d, pt: [ay + t * vy, (ax + t * vx) / K] };
      else if (best.d < 40 && d > best.d + 300) break;        // passed the stop and moving away
    }
    if (!best) best = { i: Math.max(0, S.length - 2), t: 1, d: 0, pt: S[S.length - 1] };
    last = best.i;
    best.arc = arc[best.i] + best.t * (arc[best.i + 1] - arc[best.i] || 0);
    return best;
  });
  P._arc = arc;
  return P._proj;
}

// polyline of a pattern between two stop indexes, cut exactly at the stops
function shapeSlice(P, a, b) {
  const pr = stopProj(P), A = pr[a], B = pr[b];
  const mid = B.i > A.i ? P.shape.slice(A.i + 1, B.i + 1) : [];
  return [[net.lat[P.stops[a]], net.lon[P.stops[a]]], A.pt, ...mid, B.pt, [net.lat[P.stops[b]], net.lon[P.stops[b]]]];
}

function pt(s, plan) {
  plan = plan || lastPlan;
  return s === "orig" ? [plan.from.lat, plan.from.lon] : s === "dest" ? [plan.to.lat, plan.to.lon] : [net.lat[s], net.lon[s]];
}

function drawJourney(j, plan, passed) {
  routeLayer.clearLayers();
  if (!j) return;
  drawLegs(j, plan, passed);
  if (plan || !lastPlan || !lastPlan.next) return;          // a trip under way shows its own part only
  const s = secondPart(lastPlan);                           // the way on to the last place
  if (s) drawLegs(s.walk ? { legs: [{ type: "walk", from: "orig", to: "dest", path: lastPlan.next.plan.walk.path }] } : s.j, lastPlan.next.plan);
}

function drawLegs(j, plan, passed) {
  j.legs.forEach((l, li) => {
    if (l.type === "walk") {
      L.polyline(l.path || [pt(l.from, plan), pt(l.to, plan)], { color: "#6366f1", weight: 5, opacity: .9, dashArray: "1 9", lineCap: "round" }).addTo(routeLayer);
      return;
    }
    const P = net.pats[l.p], c = lineColor(P.line);
    L.polyline(shapeSlice(P, l.from, l.to), { color: c, weight: 6, opacity: .9 }).addTo(routeLayer)
      .bindTooltip(T("lineTip", { l: P.line, h: P.head }));
    for (let i = l.from; i <= l.to; i++) {
      const s = P.stops[i], end = i === l.from || i === l.to;
      const done = passed && passed(li, i);
      L.circleMarker([net.lat[s], net.lon[s]], { radius: end ? 7 : 4, color: done ? "#999" : end ? "#222" : c, weight: 2,
        fillColor: done ? "#ccc" : "#fff", fillOpacity: 1 }).addTo(routeLayer)
        .bindTooltip(`${net.name[s]} · ${i === l.from ? "" : "~"}${fmt(l.start + P.offs[i])}`);
    }
  });
}

// on a phone the panel lies over the top of the map: keep its height for the map controls and the route framing
const panelH = () => (matchMedia("(max-width: 760px)").matches && !document.body.classList.contains("following") ? $("panel").offsetHeight : 0);
new ResizeObserver(() => document.documentElement.style.setProperty("--panel-h", panelH() + "px")).observe($("panel"));

function fitAll() {
  if (phone() && !mapShown() && !tripOn()) return;          // the map is covered: it is fitted when it opens
  map.stop();
  map.invalidateSize({ animate: false });
  const b = L.latLngBounds([]);
  routeLayer.eachLayer(l => l.getBounds ? b.extend(l.getBounds()) : l.getLatLng && b.extend(l.getLatLng()));
  pinLayer.eachLayer(l => b.extend(l.getLatLng()));
  const cls = document.body.classList;
  let top = panelH() + 30, bottom = 30;
  if (phone() && cls.contains("v-route") && !cls.contains("following")) {
    top = $("route-top").getBoundingClientRect().bottom + 24;
    bottom = $("route-sheet").offsetHeight + 24;
  }
  if (b.isValid()) map.fitBounds(b, { paddingTopLeft: [30, top], paddingBottomRight: [30, bottom], maxZoom: 16, animate: false });
}

// ---------------------------------------------------------------- footer + language / theme changes
let netData = null;
function renderFoot() {
  if (!netData) return;
  const built = new Date(netData.built * 1000).toLocaleString(I18N.locale, { dateStyle: "short", timeStyle: "short" });
  const more = (h, html) => `<details><summary>${T(h)}</summary><div>${html}</div></details>`;
  const mail = "simmerdiman@gmail.com";
  $("foot").innerHTML = `<div class="ab-top"><b>A2B Novi Sad</b><p>${T("aboutText")}</p></div>
    <div class="ab-row"><span>${T("dev")}</span><b>${T("devName")}</b></div>
    <div class="ab-row"><span>${T("contact")}</span><a href="mailto:${mail}">${mail}</a></div>`
    + more("srcH", `<b>${T("unofficial")}</b><br>
    ${T("footData", { link: '<a href="http://www.gspns.co.rs/red-voznje/gradski" target="_blank" rel="noopener">gspns.co.rs</a>', from: netData.calendars.map(c => fmtDate(c.from)).join(", "), built })}
    ${T("footApprox", { a: `<span class="approx">${T("approxWord")}</span>` })}
    ${status && status.error ? `<br><b class="err">${esc(T("updFail", { e: status.error }))}</b>` : ""}
    <br>${T("footOsm")}`)
    + more("privH", T("privText")) + more("termH", T("termText"));
}
// Ad place at the bottom of the first screen on phones. ad.json: {} = nothing is shown (no empty frame), or
// {"img": "ads/x.jpg", "url": "https://...", "alt": "text", "until": "2027-01-31"} (picture about 1100 x 570).
let adData = null;
function renderAd() {
  const box = $("ad"), a = adData;
  box.innerHTML = "";
  if (!a || !a.img || !/^https:\/\//.test(a.url || "") || (a.until && new Date(a.until + "T23:59:59") < new Date())) return;
  const link = Object.assign(document.createElement("a"), { href: a.url, target: "_blank", rel: "noopener sponsored" });
  const img = Object.assign(new Image(), { src: a.img, alt: a.alt || "" });
  img.onerror = () => { box.innerHTML = ""; };              // no network, no picture: no broken frame
  link.append(img, Object.assign(document.createElement("small"), { textContent: T("ad") }));
  box.append(link);
}
fetch("ad.json", { cache: "no-cache" }).then(r => r.json()).then(a => { adData = a; renderAd(); }).catch(() => {});

I18N.onChange(() => {
  renderAd();
  for (const w of ["from", "to", "next"]) if (place[w] && place[w].gps) $(w).value = T("myLoc");
  whenSync();
  renderFoot();
  if (lastPlan) { render(); planMsg(); }
  drawPins();
  Base.set();
});
if (window.Theme) Theme.onChange(() => Base.set());

// ---------------------------------------------------------------- start
async function load() {
  Base.set();
  msg(T("loading"));
  const [data, st] = await Promise.all([
    fetch("network.json", { cache: "no-cache" }).then(r => r.json()),
    location.port === "8766" ? fetch("/api/status").then(r => r.json()).catch(() => ({})) : {},   // local server only
  ]);
  net = new Planner.Network(data);
  net.name = net.name.map(niceName);
  for (const P of net.pats) P.head = niceName(P.head);
  netData = data;
  status = st;
  renderFoot();
  msg("");
  Geo.load().catch(() => {});            // address book in the background
  if (window.Walk) Walk.load().catch(() => {});   // street network for walking directions
  whenSync();
  if (window.Stops) Stops.draw();
  if (!place.from) useGps();
  if (window.Follow) Follow.restore();
}
// loading screen: at least the logo animation (~1.6 s), then fade out once the timetable is ready
const splashMin = new Promise(r => setTimeout(r, 1700));
function hideSplash() {
  const s = $("splash");
  if (!s || s.classList.contains("hide")) return;
  s.classList.add("hide");
  document.documentElement.classList.remove("boot");       // status bar back from the start screen's blue
  Theme.apply();
  setTimeout(() => s.remove(), 600);
}
if (!window.INSTALL_GATE) load().catch(e => msg(T("loadFail", { e }), true)).finally(() => splashMin.then(() => { hideSplash(); map.invalidateSize(); }));
setTimeout(hideSplash, 12000);           // never keep it longer than that (slow network)
if ("serviceWorker" in navigator && location.protocol !== "file:" && location.port !== "8766")
  navigator.serviceWorker.register("sw.js").catch(() => {});   // offline + home-screen app
