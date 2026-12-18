"use strict";

const $ = id => document.getElementById(id);
const COLORS = ["#2f6fdd", "#d9480f", "#2b8a3e", "#ae3ec9", "#c92a2a", "#1098ad", "#e67700", "#5f3dc4"];
let net = null, status = null;
const place = { from: null, to: null };      // {name, lat, lon, gps?}
let lastPlan = null, selected = 0;

// ---------------------------------------------------------------- helpers
const fmt = s => { s = Math.round(s / 60) * 60; s = ((s % 86400) + 86400) % 86400; return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}`; };
const mins = s => Math.max(1, Math.round(s / 60));
const fmtDate = iso => iso.split("-").reverse().join(".");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const fmtDist = m => m < 1000 ? `${Math.round(m / 10) * 10} м` : `${(m / 1000).toFixed(1)} км`;
function lineColor(line) {
  let h = 0;
  for (const c of line) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
function msg(text, err) { $("msg").textContent = text; $("msg").className = err ? "err" : ""; }

// ---------------------------------------------------------------- map
const map = L.map("map", { zoomControl: true }).setView([45.2551, 19.8452], 13);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const routeLayer = L.layerGroup().addTo(map);
const pinLayer = L.layerGroup().addTo(map);
const pinIcon = ch => L.divIcon({ className: "pin", html: ch, iconSize: [26, 26], iconAnchor: [13, 24] });

function drawPins() {
  pinLayer.clearLayers();
  if (place.from && !place.from.gps) L.marker([place.from.lat, place.from.lon], { icon: pinIcon("🟢") }).addTo(pinLayer).bindTooltip("Откуда: " + place.from.name);
  if (place.to) L.marker([place.to.lat, place.to.lon], { icon: pinIcon("📍") }).addTo(pinLayer).bindTooltip("Куда: " + place.to.name);
}

map.on("click", e => {
  if (window.Follow && Follow.active()) return;
  const { lat, lng } = e.latlng;
  const div = document.createElement("div");
  const b1 = Object.assign(document.createElement("button"), { textContent: "Отсюда" });
  const b2 = Object.assign(document.createElement("button"), { textContent: "Сюда" });
  b2.style.marginLeft = "6px";
  div.append(b1, b2);
  const pop = L.popup().setLatLng(e.latlng).setContent(div).openOn(map);
  const pick = which => {
    map.closePopup(pop);
    setPlace(which, { name: `${lat.toFixed(5)}, ${lng.toFixed(5)}`, lat, lon: lng });
    reverseName(which);
    if (place.from && place.to) search();
  };
  b1.onclick = () => pick("from");
  b2.onclick = () => pick("to");
});

async function reverseName(which) {
  const p = place[which];
  try {
    const name = await Geo.reverse(p.lat, p.lon);
    if (place[which] === p && name) { p.name = name; $(which).value = name; drawPins(); }
  } catch { /* keep coordinates */ }
}

// ---------------------------------------------------------------- live position
// watchPosition with high accuracy: the browser sends a fix every 1-2 s while the page is open.
const me = { pos: null, watchId: null, dot: null, ring: null, waiters: [] };

function startWatch() {
  if (me.watchId !== null || !navigator.geolocation) return;
  me.watchId = navigator.geolocation.watchPosition(onPos, err => {
    if (err.code === 1) {           // permission denied: no point in watching
      navigator.geolocation.clearWatch(me.watchId);
      me.watchId = null;
      msg("Геопозиция запрещена в настройках браузера. Введите адрес «Откуда».", true);
    }
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}

function onPos(p) {
  const c = p.coords;
  const fix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy || 50, t: p.timestamp || Date.now(),
    speed: c.speed, heading: c.heading };
  // a much worse fix right after a good one is usually a cell/wifi jump: skip it
  if (me.pos && fix.acc > Math.max(60, me.pos.acc * 3) && fix.t - me.pos.t < 15000) return;
  me.pos = fix;
  const ll = [fix.lat, fix.lon];
  if (!me.dot) {
    me.ring = L.circle(ll, { radius: fix.acc, color: "#4f46e5", weight: 1, fillOpacity: .12, interactive: false }).addTo(map);
    me.dot = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#4f46e5", fillOpacity: 1 }).addTo(map);
  } else {
    me.ring.setLatLng(ll).setRadius(fix.acc);
    me.dot.setLatLng(ll);
  }
  if (place.from && place.from.gps) { place.from.lat = fix.lat; place.from.lon = fix.lon; }
  me.waiters.splice(0).forEach(f => f(fix));
  if (window.Follow) Follow.onPos(fix);
}

function waitFix(ms) {
  if (me.pos && Date.now() - me.pos.t < 120000) return Promise.resolve(me.pos);
  startWatch();
  return new Promise(res => {
    me.waiters.push(res);
    setTimeout(() => res(me.pos), ms);
  });
}

function useGps() {
  startWatch();
  setPlace("from", { name: "Моё местоположение", gps: true, lat: me.pos ? me.pos.lat : 0, lon: me.pos ? me.pos.lon : 0 });
}

$("gps").onclick = () => { useGps(); if (place.to) search(); };
$("me").onclick = () => {
  startWatch();
  if (window.Follow && Follow.active()) Follow.recenter();
  if (me.pos) map.setView([me.pos.lat, me.pos.lon], Math.max(map.getZoom(), 16));
  else waitFix(10000).then(p => p && map.setView([p.lat, p.lon], 16));
};

// ---------------------------------------------------------------- address fields
function setPlace(which, p) {
  place[which] = p;
  $(which).value = p ? p.name : "";
  hideSugg(which);
  drawPins();
  if (which === "to" && window.Saved) Saved.updateStar();
}
function hideSugg(which) { $(which + "-sugg").style.display = "none"; }

async function geocode(which) {
  const q = $(which).value.trim();
  if (!q) return null;
  if (place[which] && place[which].name === q) return place[which];
  msg("Ищу адрес…");
  let res;
  try {
    res = await Geo.geocode(q);
  } catch (e) { msg("Поиск адреса недоступен: " + e.message, true); return null; }
  if (!res.length) { msg(`Адрес «${q}» не найден в Нови-Саде. Попробуйте иначе или кликните по карте.`, true); return null; }
  const exactNS = res.filter(r => r.ns && r.num);
  if (res.length === 1 || exactNS.length === 1) {
    const r = res.length === 1 ? res[0] : exactNS[0];
    setPlace(which, r); msg(""); return r;
  }
  showSugg(which, res);
  msg("Выберите вариант из списка.");
  return null;
}

function showSugg(which, list, title) {
  const ul = $(which + "-sugg");
  ul.innerHTML = title ? `<li class="title">${esc(title)}</li>` : "";
  for (const r of list) {
    const li = document.createElement("li");
    li.innerHTML = `${r.icon ? r.icon + " " : ""}${esc(r.label || r.name)}<small>${esc(r.full || (r.label ? r.name : ""))}</small>`;
    const pick = ev => {
      ev.preventDefault();
      if (r.gps) useGps(); else setPlace(which, { name: r.name, lat: r.lat, lon: r.lon });
      msg("");
      if (place.from && place.to) search();
    };
    li.onmousedown = pick;
    li.ontouchstart = pick;
    ul.append(li);
  }
  ul.style.display = list.length ? "block" : "none";
}

for (const which of ["from", "to"]) {
  $(which).addEventListener("input", () => {
    place[which] = null;
    if (which === "to" && window.Saved) Saved.updateStar();
    if ($(which).value.trim()) hideSugg(which); else if (window.Saved) Saved.suggest(which);
  });
  $(which).addEventListener("focus", () => { if (!$(which).value.trim() && window.Saved) Saved.suggest(which); });
  $(which).addEventListener("blur", () => setTimeout(() => hideSugg(which), 200));
}

$("swap").onclick = () => {
  const a = place.from, b = place.to, va = $("from").value, vb = $("to").value;
  place.from = b; place.to = a; $("from").value = vb; $("to").value = va;
  drawPins();
  if (window.Saved) Saved.updateStar();
  if (place.from && place.to) search();
};

$("when-mode").onchange = () => {
  const on = $("when-mode").value === "dep";
  $("when").hidden = !on;
  if (on && !$("when").value) {
    const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000);
    $("when").value = d.toISOString().slice(0, 16);
  }
};

$("form").onsubmit = ev => { ev.preventDefault(); search(); };

// ---------------------------------------------------------------- search
async function search() {
  if (!net) { msg("Расписание ещё загружается…"); return; }
  if (!place.from && !$("from").value.trim()) useGps();
  let from = place.from || await geocode("from");
  if (!from) return;
  if (from.gps) {
    msg("Определяю местоположение…");
    const fix = await waitFix(12000);
    if (!fix) { msg("Нет геопозиции. Введите адрес «Откуда».", true); return; }
    from.lat = fix.lat; from.lon = fix.lon;
  }
  const to = place.to || await geocode("to");
  if (!to) { if (!$("to").value.trim()) msg("Укажите, куда ехать.", true); return; }
  const when = $("when-mode").value === "dep" && $("when").value ? new Date($("when").value) : new Date();
  msg("Строю маршрут…");
  await new Promise(r => setTimeout(r, 10));
  const t = performance.now();
  lastPlan = net.plan({ lat: from.lat, lon: from.lon }, { lat: to.lat, lon: to.lon }, when);
  lastPlan.from = { ...from }; lastPlan.to = { ...to };
  selected = 0;
  render();
  const n = lastPlan.journeys.length;
  msg(n ? `${lastPlan.dayName}, расписание с ${fmtDate(lastPlan.validFrom)} · ${Math.round(performance.now() - t)} мс` :
    "Автобусом не найдено (дальше 1,3 км от остановок или нет рейсов в ближайшие часы).", !n);
  if (window.Saved) Saved.remember(from, to);
  fitAll();
}

function stopName(s, plan) {
  plan = plan || lastPlan;
  return s === "orig" ? plan.from.name : s === "dest" ? plan.to.name : net.name[s];
}

function render() {
  const box = $("results");
  box.innerHTML = "";
  if (!lastPlan) return;
  const { journeys, walk } = lastPlan;
  journeys.forEach((j, idx) => {
    const div = document.createElement("div");
    div.className = "opt" + (idx === selected ? " sel" : "");
    const rides = j.legs.filter(l => l.type === "ride");
    const walkMin = j.legs.filter(l => l.type === "walk").reduce((a, l) => a + l.sec, 0);
    const chips = rides.map(l => lineChip(net.pats[l.p].line)).join(" › ");
    const tr = rides.length - 1;
    div.innerHTML = `<div class="top"><span class="times">${fmt(j.depart)} → ${fmt(j.arrive)}</span>
      <span class="dur">${mins(j.arrive - j.depart)} мин</span></div>
      <div class="chips">${chips} <span>· ${tr ? tr + (tr === 1 ? " пересадка" : " пересадки") : "без пересадок"} · пешком ${mins(walkMin)} мин</span></div>
      <div class="legs">${j.legs.map(l => legHtml(l)).join("")}
        <button type="button" class="go-btn">▶ Еду — следить за поездкой</button></div>`;
    div.onclick = () => { if (selected !== idx) { selected = idx; render(); fitAll(); } };
    div.querySelector(".go-btn").onclick = ev => { ev.stopPropagation(); Follow.start(j, lastPlan); };
    box.append(div);
  });
  if (walk.sec <= 45 * 60) {
    const div = document.createElement("div");
    div.className = "opt";
    div.innerHTML = `<div class="top"><span class="times">Пешком</span><span class="dur">${mins(walk.sec)} мин</span></div>
      <div class="chips">≈ ${(walk.m / 1000).toFixed(1)} км по прямой с поправкой на улицы</div>`;
    box.append(div);
  }
  drawJourney(journeys[selected]);
}

const lineChip = line => `<span class="chip" style="background:${lineColor(line)}">${esc(line)}</span>`;

function legHtml(l, plan) {
  if (l.type === "walk") {
    const to = l.to === "dest" ? "до места назначения" : "до остановки " + esc(stopName(l.to, plan));
    return `<div class="leg"><span class="t">${fmt(l.start)}</span><span class="d">🚶 ${mins(l.sec)} мин ${to}
      <small>(${fmtDist(l.m * 1.3)})</small></span></div>`;
  }
  const P = net.pats[l.p];
  const exact = l.from === 0;
  const head = P.head.split(" - ").at(-1);
  return `<div class="leg"><span class="t ${exact ? "" : "approx"}">${exact ? "" : "~"}${fmt(l.dep)}</span>
    <span class="d">${lineChip(P.line)} <b>${esc(net.name[P.stops[l.from]])}</b> → ${esc(head)}<br>
    <small>${exact ? "отправление с конечной по расписанию" : `с конечной в ${fmt(l.start)} по расписанию`},
    ${l.to - l.from} ост.</small></span></div>
    <div class="leg"><span class="t approx">~${fmt(l.arr)}</span><span class="d">выход: <b>${esc(net.name[P.stops[l.to]])}</b></span></div>`;
}

// polyline of a pattern between two stop indexes
function shapeSlice(P, a, b) {
  if (!P._idx) {
    let last = 0;
    P._idx = P.stops.map(s => {
      let best = last, bd = Infinity;
      for (let i = last; i < P.shape.length; i++) {
        const d = Planner.dist(net.lat[s], net.lon[s], P.shape[i][0], P.shape[i][1]);
        if (d < bd) { bd = d; best = i; }
      }
      last = best;
      return best;
    });
  }
  const pts = P.shape.slice(P._idx[a], P._idx[b] + 1);
  return [[net.lat[P.stops[a]], net.lon[P.stops[a]]], ...pts, [net.lat[P.stops[b]], net.lon[P.stops[b]]]];
}

function pt(s, plan) {
  plan = plan || lastPlan;
  return s === "orig" ? [plan.from.lat, plan.from.lon] : s === "dest" ? [plan.to.lat, plan.to.lon] : [net.lat[s], net.lon[s]];
}

function drawJourney(j, plan, passed) {
  routeLayer.clearLayers();
  if (!j) return;
  j.legs.forEach((l, li) => {
    if (l.type === "walk") {
      L.polyline([pt(l.from, plan), pt(l.to, plan)], { color: "#555", weight: 4, dashArray: "4 8" }).addTo(routeLayer);
      return;
    }
    const P = net.pats[l.p], c = lineColor(P.line);
    L.polyline(shapeSlice(P, l.from, l.to), { color: c, weight: 6, opacity: .85 }).addTo(routeLayer)
      .bindTooltip(`Линия ${P.line}: ${P.head}`);
    for (let i = l.from; i <= l.to; i++) {
      const s = P.stops[i], end = i === l.from || i === l.to;
      const done = passed && passed(li, i);
      L.circleMarker([net.lat[s], net.lon[s]], { radius: end ? 7 : 4, color: done ? "#999" : end ? "#222" : c, weight: 2,
        fillColor: done ? "#ccc" : "#fff", fillOpacity: 1 }).addTo(routeLayer)
        .bindTooltip(`${net.name[s]} · ${i === l.from ? "" : "~"}${fmt(l.start + P.offs[i])}`);
    }
  });
}

function fitAll() {
  map.invalidateSize();
  const b = L.latLngBounds([]);
  routeLayer.eachLayer(l => l.getBounds ? b.extend(l.getBounds()) : l.getLatLng && b.extend(l.getLatLng()));
  pinLayer.eachLayer(l => b.extend(l.getLatLng()));
  if (b.isValid()) map.fitBounds(b, { padding: [30, 30], maxZoom: 16 });
}

// ---------------------------------------------------------------- start
async function load() {
  msg("Загружаю расписание…");
  const [data, st] = await Promise.all([
    fetch("network.json", { cache: "no-cache" }).then(r => r.json()),
    location.port === "8766" ? fetch("/api/status").then(r => r.json()).catch(() => ({})) : {},   // local server only
  ]);
  net = new Planner.Network(data);
  status = st;
  const built = new Date(data.built * 1000);
  $("foot").innerHTML = `Данные: официальный сайт <a href="http://www.gspns.co.rs/red-voznje/gradski" target="_blank">gspns.co.rs</a>
    (расписание с ${data.calendars.map(c => fmtDate(c.from)).join(", ")}), обновлено ${built.toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}.
    GSP публикует время только с конечных; <span class="approx">~время</span> на других остановках рассчитано по расстоянию.
    ${st.error ? `<br><b style="color:#b42318">Последнее обновление не удалось: ${esc(st.error)}</b>` : ""}
    <br>Адреса и карта: © OpenStreetMap.`;
  msg("");
  if (!place.from) useGps();
  if (window.Follow) Follow.restore();
}
load().catch(e => msg("Не удалось загрузить расписание: " + e, true));
if ("serviceWorker" in navigator && location.protocol !== "file:" && location.port !== "8766")
  navigator.serviceWorker.register("sw.js").catch(() => {});   // offline + home-screen app
