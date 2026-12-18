"use strict";

const $ = id => document.getElementById(id);
const COLORS = ["#2f6fdd", "#d9480f", "#2b8a3e", "#ae3ec9", "#c92a2a", "#1098ad", "#e67700", "#5f3dc4"];
let net = null, status = null;
const place = { from: null, to: null };      // {name, lat, lon}
let lastPlan = null, selected = 0;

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
  if (place.from) L.marker([place.from.lat, place.from.lon], { icon: pinIcon("🟢") }).addTo(pinLayer).bindTooltip("Откуда: " + place.from.name);
  if (place.to) L.marker([place.to.lat, place.to.lon], { icon: pinIcon("📍") }).addTo(pinLayer).bindTooltip("Куда: " + place.to.name);
}

map.on("click", e => {
  const { lat, lng } = e.latlng;
  const div = document.createElement("div");
  const b1 = Object.assign(document.createElement("button"), { textContent: "Отсюда" });
  const b2 = Object.assign(document.createElement("button"), { textContent: "Сюда" });
  b2.style.marginLeft = "6px";
  div.append(b1, b2);
  const pop = L.popup().setLatLng(e.latlng).setContent(div).openOn(map);
  const pick = async which => {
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

// ---------------------------------------------------------------- address fields
function setPlace(which, p) {
  place[which] = p;
  $(which).value = p ? p.name : "";
  hideSugg(which);
  drawPins();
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

function showSugg(which, list) {
  const ul = $(which + "-sugg");
  ul.innerHTML = "";
  for (const r of list) {
    const li = document.createElement("li");
    li.innerHTML = `${esc(r.name)}<small>${esc(r.full)}</small>`;
    li.onmousedown = ev => { ev.preventDefault(); setPlace(which, r); msg(""); if (place.from && place.to) search(); };
    ul.append(li);
  }
  ul.style.display = "block";
}

for (const which of ["from", "to"]) {
  $(which).addEventListener("input", () => { place[which] = null; hideSugg(which); });
  $(which).addEventListener("blur", () => setTimeout(() => hideSugg(which), 150));
}

$("gps").onclick = () => locate(true);
function locate(thenSearch) {
  if (!navigator.geolocation) { msg("Браузер не даёт геопозицию.", true); return; }
  msg("Определяю местоположение…");
  navigator.geolocation.getCurrentPosition(pos => {
    const { latitude: lat, longitude: lon } = pos.coords;
    setPlace("from", { name: "Моё местоположение", lat, lon });
    msg("");
    if (thenSearch && place.to) search();
  }, err => msg("Геопозиция недоступна (" + err.message + "). Введите адрес «Откуда».", true),
  { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

$("swap").onclick = () => {
  const a = place.from, b = place.to, va = $("from").value, vb = $("to").value;
  place.from = b; place.to = a; $("from").value = vb; $("to").value = va;
  drawPins();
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
  const from = place.from || await geocode("from");
  if (!from) { if (!$("from").value.trim()) msg("Укажите, откуда ехать (◎ — моё местоположение).", true); return; }
  const to = place.to || await geocode("to");
  if (!to) { if (!$("to").value.trim()) msg("Укажите, куда ехать.", true); return; }
  const when = $("when-mode").value === "dep" && $("when").value ? new Date($("when").value) : new Date();
  msg("Строю маршрут…");
  await new Promise(r => setTimeout(r, 10));
  const t = performance.now();
  lastPlan = net.plan(from, to, when);
  selected = 0;
  render();
  const n = lastPlan.journeys.length;
  msg(n ? `${lastPlan.dayName}, расписание с ${fmtDate(lastPlan.validFrom)} · ${Math.round(performance.now() - t)} мс` :
    "Автобусом не найдено (дальше 1,3 км от остановок или нет рейсов в ближайшие часы).", !n);
  fitAll();
}

const fmt = s => { s = Math.round(s / 60) * 60; s = ((s % 86400) + 86400) % 86400; return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}`; };
const mins = s => Math.max(1, Math.round(s / 60));
const fmtDate = iso => iso.split("-").reverse().join(".");
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function lineColor(line) {
  let h = 0;
  for (const c of line) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
function stopName(s) { return s === "orig" ? place.from.name : s === "dest" ? place.to.name : net.name[s]; }

function render() {
  const box = $("results");
  box.innerHTML = "";
  const { journeys, walk } = lastPlan;
  journeys.forEach((j, idx) => {
    const div = document.createElement("div");
    div.className = "opt" + (idx === selected ? " sel" : "");
    const rides = j.legs.filter(l => l.type === "ride");
    const walkMin = j.legs.filter(l => l.type === "walk").reduce((a, l) => a + l.sec, 0);
    const chips = rides.map(l => {
      const P = net.pats[l.p];
      return `<span class="chip" style="background:${lineColor(P.line)}">${esc(P.line)}</span>`;
    }).join(" › ");
    const tr = rides.length - 1;
    div.innerHTML = `<div class="top"><span class="times">${fmt(j.depart)} → ${fmt(j.arrive)}</span>
      <span class="dur">${mins(j.arrive - j.depart)} мин</span></div>
      <div class="chips">${chips} <span>· ${tr ? tr + (tr === 1 ? " пересадка" : " пересадки") : "без пересадок"} · пешком ${mins(walkMin)} мин</span></div>
      <div class="legs">${j.legs.map(legHtml).join("")}</div>`;
    div.onclick = () => { selected = idx; render(); fitAll(); };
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

function legHtml(l) {
  if (l.type === "walk") {
    const to = l.to === "dest" ? "до места назначения" : "до остановки " + esc(stopName(l.to));
    return `<div class="leg"><span class="t">${fmt(l.start)}</span><span class="d">🚶 ${mins(l.sec)} мин ${to}
      <small>(${Math.round(l.m * 1.3 / 10) * 10} м)</small></span></div>`;
  }
  const P = net.pats[l.p];
  const exact = l.from === 0;
  const head = P.head.split(" - ").at(-1);
  return `<div class="leg"><span class="t ${exact ? "" : "approx"}">${exact ? "" : "~"}${fmt(l.dep)}</span>
    <span class="d"><span class="chip" style="background:${lineColor(P.line)}">${esc(P.line)}</span>
    <b>${esc(net.name[P.stops[l.from]])}</b> → ${esc(head)}<br>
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

function pt(s) { return s === "orig" ? [place.from.lat, place.from.lon] : s === "dest" ? [place.to.lat, place.to.lon] : [net.lat[s], net.lon[s]]; }

function drawJourney(j) {
  routeLayer.clearLayers();
  if (!j) return;
  for (const l of j.legs) {
    if (l.type === "walk") {
      L.polyline([pt(l.from), pt(l.to)], { color: "#555", weight: 4, dashArray: "4 8" }).addTo(routeLayer);
      continue;
    }
    const P = net.pats[l.p], c = lineColor(P.line);
    L.polyline(shapeSlice(P, l.from, l.to), { color: c, weight: 6, opacity: .85 }).addTo(routeLayer)
      .bindTooltip(`Линия ${P.line}: ${P.head}`);
    for (let i = l.from; i <= l.to; i++) {
      const s = P.stops[i], end = i === l.from || i === l.to;
      L.circleMarker([net.lat[s], net.lon[s]], { radius: end ? 6 : 3, color: end ? "#222" : c, weight: 2,
        fillColor: "#fff", fillOpacity: 1 }).addTo(routeLayer)
        .bindTooltip(`${net.name[s]} · ${i === l.from ? "" : "~"}${fmt(l.start + P.offs[i])}`);
    }
  }
}

function fitAll() {
  map.invalidateSize();
  const b = L.latLngBounds([]);
  routeLayer.eachLayer(l => l.getBounds ? b.extend(l.getBounds()) : l.getLatLng && b.extend(l.getLatLng()));
  pinLayer.eachLayer(l => b.extend(l.getLatLng()));
  if (b.isValid()) map.fitBounds(b, { padding: [30, 30], maxZoom: 16 });
}

function msg(text, err) { $("msg").textContent = text; $("msg").className = err ? "err" : ""; }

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
  locate(false);
}
load().catch(e => msg("Не удалось загрузить расписание: " + e, true));
