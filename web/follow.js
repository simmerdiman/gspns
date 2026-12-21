// Follow mode ("Go"): follows the chosen journey with live GPS - where I am on the route, next stop,
// stops left to the exit, a beep before the exit, automatic switch walk -> bus -> walk.
"use strict";

window.Follow = (() => {
  const K = "gspns.follow";
  let st = null;              // {j, plan:{from,to,date}, built, leg, prog, auto, alerted, started}
  let timer = null, wake = null, actx = null, lastDrawKey = "", lastScroll = "";

  const active = () => !!st;
  const legs = () => st.j.legs;
  const cur = () => legs()[st.leg];
  const nowSec = () => (Date.now() - st.plan.date) / 1000;
  const freshFix = () => me.pos && Date.now() - me.pos.t < 30000 && me.pos.acc < 150 ? me.pos : null;

  // ---------------------------------------------------------- geometry
  function prep(P) {
    if (P._stopArc) return;
    const pr = stopProj(P);                       // stop positions along the route line (app.js)
    P._stopArc = pr.map(x => x.arc);
    P._seg = pr.map(x => x.i);
  }

  // position on a ride leg as a fractional stop index (5.4 = 40 % between stop 5 and 6) + distance off the route
  function project(l, fix) {
    const P = net.pats[l.p];
    prep(P);
    const n = P.stops.length;
    const v0 = P._seg[Math.max(0, l.from - 1)], v1 = Math.min(P.shape.length - 1, P._seg[Math.min(n - 1, l.to + 1)] + 1);
    const k = Math.cos(fix.lat * Math.PI / 180);
    const X = lo => lo * 111320 * k, Y = la => la * 110540;
    const px = X(fix.lon), py = Y(fix.lat);
    let best = { d: Infinity, arc: 0 };
    for (let i = v0; i < v1; i++) {
      const ax = X(P.shape[i][1]), ay = Y(P.shape[i][0]), bx = X(P.shape[i + 1][1]), by = Y(P.shape[i + 1][0]);
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d < best.d) best = { d, arc: P._arc[i] + t * Math.sqrt(L2) };
    }
    if (v0 === v1) best = { d: Planner.dist(fix.lat, fix.lon, net.lat[P.stops[l.from]], net.lon[P.stops[l.from]]), arc: P._stopArc[l.from] };
    // arc -> fractional stop index
    const SA = P._stopArc;
    let p = l.from;
    if (best.arc <= SA[Math.max(0, l.from - 1)]) p = Math.max(0, l.from - 1);
    else for (let i = Math.max(0, l.from - 1); i < Math.min(n - 1, l.to + 1); i++) {
      if (best.arc >= SA[i] && best.arc <= SA[i + 1]) { p = i + (SA[i + 1] > SA[i] ? (best.arc - SA[i]) / (SA[i + 1] - SA[i]) : 0); break; }
      p = i + 1;
    }
    return { p, d: best.d };
  }

  // scheduled seconds from the trip start at a fractional stop index
  function offsAt(P, p) {
    const i = Math.max(0, Math.min(P.offs.length - 1, Math.floor(p)));
    const f = p - i;
    return i + 1 < P.offs.length ? P.offs[i] + f * (P.offs[i + 1] - P.offs[i]) : P.offs[i];
  }

  // ---------------------------------------------------------- start / stop / persist
  function start(j, plan) {
    Compass.request();                            // iPhone allows asking for the compass only right in the tap
    st = { j, plan: { from: plan.from, to: plan.to, date: +plan.date, next: plan.next ? { to: plan.next.to } : null }, built: net.data.built,
      leg: 0, prog: -Infinity, auto: true, alerted: {}, started: Date.now() };
    unlockAudio();
    begin();
  }

  function begin() {
    startWatch();
    requestWake();
    document.body.classList.add("following");
    $("plan-view").hidden = true;
    $("follow-view").hidden = false;
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) update(); }, 3000);
    lastDrawKey = "";
    map.invalidateSize();
    update();
    const f = freshFix();
    if (f) map.setView([f.lat, f.lon], 17);
    else { drawJourney(st.j, st.plan); fitAll(); }
    if (!Compass.needsTap()) Compass.request();
    Nav.open().then(ok => { if (ok && st) { lastDrawKey = ""; update(); } else if (ok) Nav.close(); });
  }
  // trip restored after the app was reloaded: the first tap anywhere switches the compass on
  document.addEventListener("click", () => { if (st && Compass.needsTap()) Compass.request(); });

  function stop() {
    st = null;
    localStorage.removeItem(K);
    clearInterval(timer);
    if (wake) { wake.release().catch(() => {}); wake = null; }
    drawBus(null); liveT = 0; offPath = 0;
    Nav.close();
    document.body.classList.remove("following");
    $("plan-view").hidden = false;
    $("follow-view").hidden = true;
    map.invalidateSize();
    drawPins();
    if (lastPlan) render(); else routeLayer.clearLayers();
    if (phone()) View.set(lastPlan ? "results" : "search");
  }

  let savedKey = "", savedAt = 0;
  function persist() {
    if (!st) return;
    const k = `${st.started}|${st.leg}|${Math.floor(st.prog + 0.05)}|${st.manual}`;       // at a new stop or step, otherwise now and then
    if (k === savedKey && Date.now() - savedAt < 30000) return;
    savedKey = k; savedAt = Date.now();
    try { localStorage.setItem(K, JSON.stringify({ ...st, prog: Number.isFinite(st.prog) ? st.prog : null })); } catch { /* full */ }
  }

  function restore() {
    let s;
    try { s = JSON.parse(localStorage.getItem(K)); } catch { s = null; }
    if (!s) return;
    // same timetable build, started less than 4 h ago and not finished long ago
    if (s.built !== net.data.built || Date.now() - s.started > 4 * 3600e3 || (Date.now() - s.plan.date) / 1000 > s.j.arrive + 1800) {
      localStorage.removeItem(K);
      return;
    }
    st = { ...s, prog: s.prog === null ? -Infinity : s.prog, auto: true };
    begin();
  }

  function setLeg(i) {
    st.leg = Math.max(0, Math.min(legs().length - 1, i));
    st.prog = -Infinity;
    st.manual = false;
    persist();
    update();
  }

  // ---------------------------------------------------------- wake lock + sound
  async function requestWake() {
    try { if (navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request("screen"); wake.addEventListener("release", () => { wake = null; }); } } catch { /* not allowed */ }
  }
  document.addEventListener("visibilitychange", () => { if (st && document.visibilityState === "visible") { requestWake(); update(); } });

  function unlockAudio() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
      const o = actx.createOscillator(), g = actx.createGain();       // silent tick unlocks iOS audio
      g.gain.value = 0; o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.01);
    } catch { actx = null; }
  }

  function beep(times) {
    if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);
    if (!actx) return;
    for (let i = 0; i < times; i++) {
      const t = actx.currentTime + i * 0.35;
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = i % 2 ? 660 : 880;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(actx.destination);
      o.start(t); o.stop(t + 0.3);
    }
  }

  // ---------------------------------------------------------- tracking
  function onPos(fix) {
    if (!st) return;
    Nav.onFix(fix);
    reroute(fix);
    update();
    if (st.auto && !Nav.active()) map.panTo([fix.lat, fix.lon], { animate: true });
  }

  // on foot and off the drawn path (three fixes in a row, more than 35 m): draw a new path from here
  let offPath = 0;
  function reroute(fix) {
    const l = cur();
    if (l.type !== "walk" || !l.path || fix.acc > 40 || !window.Walk || !Walk.ready()) { offPath = 0; return; }
    const k = Math.cos(fix.lat * Math.PI / 180) * 111320, X = p => p[1] * k, Y = p => p[0] * 111320;
    const px = fix.lon * k, py = fix.lat * 111320;
    let d = Infinity;
    for (let i = 0; i + 1 < l.path.length; i++) {
      const ax = X(l.path[i]), ay = Y(l.path[i]), dx = X(l.path[i + 1]) - ax, dy = Y(l.path[i + 1]) - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1e-9)));
      d = Math.min(d, Math.hypot(px - ax - t * dx, py - ay - t * dy));
    }
    offPath = d > Math.max(35, fix.acc + 15) ? offPath + 1 : 0;
    if (offPath < 3) return;
    offPath = 0;
    const r = Walk.route([fix.lat, fix.lon], pt(l.to, st.plan));
    if (r) { l.path = r.path; l.realM = r.m; lastDrawKey = ""; }
  }

  function recenter() { if (st) { st.auto = true; Nav.follow(); } }
  map.on("dragstart", () => { if (st) st.auto = false; });

  function update() {
    if (!st) return;
    const fix = freshFix();
    let l = cur();
    // ---- automatic leg switching
    if (fix) {
      if (l.type === "ride") {
        const r = project(l, fix);
        if (r.d < Math.max(60, fix.acc + 30)) {
          st.prog = st.manual ? r.p : Math.max(st.prog, r.p);   // GPS is back: it overrides a stop marked by hand
          st.manual = false;
        }
        if (st.prog >= l.to - 0.08 && st.leg < legs().length - 1) { setLeg(st.leg + 1); return; }
      } else {
        const next = legs()[st.leg + 1];
        if (next && next.type === "ride") {
          const r = project(next, fix);
          const moving = fix.speed == null || fix.speed > 2.5;
          if (r.d < 50 && r.p > next.from + 0.3 && moving) { setLeg(st.leg + 1); return; }
        }
        const [la, lo] = pt(l.to, st.plan);
        if (l.to !== "dest" && Planner.dist(fix.lat, fix.lon, la, lo) < 20 && next && next.type === "walk") { setLeg(st.leg + 1); return; }
      }
    }
    // no GPS: nothing moves by the clock (buses run late) - the step stays until GPS returns or is picked by hand
    persist();
    pollLive();
    renderCard(fix);
    redraw();
    Nav.wake();
  }

  function stopsAhead(l) {
    // list of the stops of the current ride with their state
    const P = net.pats[l.p];
    const out = [];
    for (let i = l.from; i <= l.to; i++) out.push({ i, name: net.name[P.stops[i]], t: l.start + P.offs[i], passed: st.prog >= i + 0.05 && i < l.to || st.prog >= l.to - 0.08 && i === l.to });
    return out;
  }

  function renderCard(fix) {
    const l = cur(), now = nowSec();
    const card = $("follow-card");
    const gps = fix ? T("gpsInfo", { a: Math.round(fix.acc), s: Math.max(0, Math.round((Date.now() - fix.t) / 1000)) }) : T("noGps");
    const step = T("stepOf", { i: st.leg + 1, n: legs().length });
    let html = "", list = "";

    if (l.type === "walk") {
      const target = stopName(l.to, st.plan);
      const [la, lo] = pt(l.to, st.plan);
      const d = fix ? Planner.dist(fix.lat, fix.lon, la, lo) : null;
      const next = legs()[st.leg + 1];
      if (l.to === "dest") {
        const there = d !== null && d < 40;
        html = there ? `<div class="big ok">${T("arrived")}</div><div>${esc(target)}</div>`
          : `<div class="big">${T("toDest", { d: d !== null ? fmtDist(d * 1.2) : "" })}</div><div>${esc(target)}</div>
             <div class="sub">${T("walkApprox", { m: mins((d !== null ? d * 1.3 : (l.realM || l.m * 1.3)) / 1.25) })}</div>`;
        if (st.plan.next) html += `<button type="button" class="onward">${T("onward")}<small>${esc(placeName(st.plan.next.to))}</small></button>`;
      } else {
        const P = next && next.type === "ride" ? net.pats[next.p] : null;
        const wait = P ? next.dep - now : null;
        const at = d !== null && d < 35;
        html = `<div class="big">${at ? T("atStop") : T("goToStop")}</div>
          <div><b>${esc(target)}</b>${d !== null && !at ? ` · ${fmtDist(d * 1.2)}` : ""}</div>`;
        if (P) html += `<div class="sub">${lineChips(next)} → ${esc(P.head.split(" - ").at(-1))} ${T("atTime", { t: (next.from === 0 ? "" : "~") + fmt(next.dep) })}
          ${st.live ? Live.badge(st.live) : wait > 60 ? T("inMin", { m: mins(wait) }) : wait > -120 ? T("arriving") : T("missed")}</div>`;
      }
    } else {
      const P = net.pats[l.p];
      const head = P.head.split(" - ").at(-1);
      const exitName = net.name[P.stops[l.to]];
      const boarded = st.prog >= l.from + 0.15;
      if (!boarded) {
        const wait = l.dep - now;
        html = `<div class="big">${lineChips(l)} ${T("waitBus")}</div>
          <div>→ ${esc(head)} · ${l.from === 0 ? "" : "~"}${fmt(l.dep)} ${st.live ? Live.badge(st.live) : wait > 60 ? T("inMin", { m: mins(wait) }) : ""}</div>
          <div class="sub">${T("exitCap")}: <b>${esc(exitName)}</b> · ${T("stopsN", { n: l.to - l.from })}</div>`;
      } else {
        const passed = Math.floor(st.prog + 0.05);
        const left = Math.max(0, l.to - passed);
        const nextIdx = Math.min(l.to, passed + 1);
        const remain = offsAt(P, l.to) - offsAt(P, Math.max(st.prog, l.from));
        const exitNext = left === 1;
        if (exitNext && !st.alerted[st.leg]) { st.alerted[st.leg] = true; beep(4); }
        html = `<div class="big ${exitNext ? "alert" : ""}">${exitNext ? T("exitNext") : left === 0 ? T("yourStop") : `${lineChips(l)} ${T("leftN", { n: left, w: I18N.plural(left, "stops") })}`}</div>
          <div>${T("nextCap")}: <b>${esc(net.name[P.stops[nextIdx]])}</b></div>
          <div class="sub">${T("exitCap")}: <b>${esc(exitName)}</b> · ≈ ${mins(remain)} ${T("min")}</div>`;
      }
      list = stopsAhead(l).map(s => `<div data-stop="${s.i}" class="st ${s.passed ? "passed" : ""} ${s.i === l.to ? "exit" : ""} ${s.i === l.from ? "board" : ""}">
          <span class="t">${s.i === l.from && l.from === 0 ? "" : "~"}${fmt(s.t)}</span><span class="n">${esc(s.name)}</span></div>`).join("");
    }
    const cardHtml = `<button type="button" class="card-x" aria-label="${T("finish")}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>${html}<div class="meta">${step} · ${T("arriveAt", { t: fmt(st.j.arrive) })}${fix && fix.acc < 60 ? "" : ` · <span class="warn">${fix ? gps : T("noGps")}</span>`}${l.type === "walk" && Compass.needsTap() ? ` · <span class="warn">${T(Compass.refused() ? "compassRefused" : "noCompass")}</span>` : ""}</div>`;
    if (card._html !== cardHtml) card.innerHTML = card._html = cardHtml;             // untouched when nothing changed
    const box = $("follow-legs");
    box.classList.toggle("manual", !fix);
    if (list) {
      // stops of the ride with a rail on the left and a marker that slides along it with the bus
      let wrap = box.querySelector(".stops");
      if (!wrap || wrap.dataset.forLeg !== String(st.leg)) {
        box.innerHTML = `<div class="stops" data-for-leg="${st.leg}"><div class="rail"><i></i></div><div class="mark"><svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg></div><div class="rows"></div></div>`;
        wrap = box.querySelector(".stops");
      }
      const rows = wrap.querySelector(".rows");
      if (rows.dataset.html !== list) { rows.innerHTML = list; rows.dataset.html = list; }
      requestAnimationFrame(() => placeMark(wrap, l));
    } else {
      const all = `<div class="legs-all">${legs().map((x, i) => `<div data-leg="${i}" class="${i === st.leg ? "cur" : i < st.leg ? "done" : ""}">${legHtml(x, st.plan)}</div>`).join("")}</div>`;
      if (box._html !== all || !box.querySelector(".legs-all")) box.innerHTML = box._html = all;
    }
    // keep the next stop in view inside the bottom sheet
    const nextEl = $("follow-legs").querySelector(".st:not(.passed), .cur");
    if (nextEl && $("follow-sheet").classList.contains("open") && nextEl.dataset.k !== lastScroll) {
      lastScroll = nextEl.dataset.k = `${st.leg}:${Math.floor(st.prog + 0.05)}`;
      nextEl.scrollIntoView({ block: "center", behavior: "smooth" });
    }
    document.documentElement.style.setProperty("--sheet-h", $("follow-sheet").offsetHeight + "px");   // map buttons sit above the sheet
  }

  // marker position: between the centres of the two stop rows around the current (fractional) position
  function placeMark(wrap, l) {
    const els = wrap.querySelectorAll(".st");
    if (!els.length) return;
    const boarded = st.prog >= l.from + 0.15;
    const p = boarded ? Math.max(l.from, Math.min(l.to, st.prog)) : l.from;
    const i = Math.min(els.length - 1, Math.floor(p - l.from)), f = p - l.from - i;
    const c = el => el.offsetTop + el.offsetHeight / 2;
    const y = c(els[i]) + (i + 1 < els.length ? f * (c(els[i + 1]) - c(els[i])) : 0);
    wrap.querySelector(".mark").style.transform = `translateY(${y - 11}px)`;
    wrap.querySelector(".rail i").style.height = `${Math.max(0, y - c(els[0]))}px`;
    wrap.classList.toggle("riding", boarded);
  }

  // ---------------------------------------------------------- live bus (NSmart via live.js)
  let liveT = 0, busMark = null;
  function waitingRide() {                       // the ride we are walking to / waiting for, if not on board yet
    const l = cur();
    if (l.type === "ride") return st.prog >= l.from + 0.15 ? null : l;
    const next = legs()[st.leg + 1];
    return next && next.type === "ride" ? next : null;
  }
  function pollLive() {
    if (!window.Live || !Live.enabled() || Date.now() - liveT < 20000) return;
    liveT = Date.now();
    const r = waitingRide();
    if (!r) { st.live = null; drawBus(null); return; }
    Live.forLeg(r, st.plan).then(x => { if (!st) return; st.live = x; drawBus(x); renderCard(freshFix()); });
  }
  function drawBus(x) {
    Nav.setBus(x);
    if (!x || x.lat == null) { if (busMark) { map.removeLayer(busMark); busMark = null; } return; }
    const ll = [x.lat, x.lng];
    if (!busMark) busMark = L.marker(ll, { interactive: false, zIndexOffset: 900, icon: L.divIcon({ className: "bus-mark", iconSize: [34, 34], iconAnchor: [17, 17],
      html: `<div class="bus-ic">🚌<b>${esc(x.line)}</b></div>` }) }).addTo(map);
    else busMark.setLatLng(ll);
  }

  function redraw() {
    const key = `${st.leg}:${Math.floor(st.prog + 0.05)}`;
    if (key === lastDrawKey) return;
    lastDrawKey = key;
    pinLayer.clearLayers();
    L.marker(pt("dest", st.plan), { icon: pinIcon("📍") }).addTo(pinLayer);
    const passed = (li, i) => li < st.leg || (li === st.leg && st.prog >= i + 0.05);
    drawJourney(st.j, st.plan, passed);
    Nav.draw(st.j, st.plan, passed, st.leg);
  }

  // the card's (x) ends the trip; a step in the sheet's step list can be chosen by hand if GPS got it wrong
  $("follow-card").addEventListener("click", e => { if (e.target.closest(".card-x")) stop();
    else if (e.target.closest(".onward")) { const p = st.plan; stop(); nextStage(p.to, p.next.to); }
  });
  $("follow-legs").addEventListener("click", e => {
    if (!st || freshFix()) return;          // with working GPS the app decides where you are; by hand only without GPS
    const row = e.target.closest("[data-leg]");
    if (row) { setLeg(+row.dataset.leg); return; }
    const stopRow = e.target.closest("[data-stop]");          // "I am here": put the marker on this stop
    if (stopRow && cur().type === "ride") {
      const i = +stopRow.dataset.stop, l = cur();
      if (i >= l.to) { setLeg(st.leg + 1); return; }
      st.prog = i; st.manual = true; persist(); update();
    }
  });
  const sheetH = () => document.documentElement.style.setProperty("--sheet-h", $("follow-sheet").offsetHeight + "px");
  $("follow-legs").addEventListener("transitionend", sheetH);       // the sheet animates: measure when it has settled
  // the sheet: drag the handle up / down, or tap it (half open -> full -> closed -> half open)
  function sheetTo(state) {
    const c = $("follow-sheet").classList;
    c.toggle("open", state !== "closed");
    c.toggle("full", state === "full");
    lastScroll = "";
    if (st) renderCard(freshFix());
  }
  // a "full" step only makes sense when the list does not fit in the half-open sheet
  const canGrow = () => { const b = $("follow-legs"); return b.scrollHeight > b.clientHeight + 4; };
  const sheetState = () => { const c = $("follow-sheet").classList; return c.contains("full") ? "full" : c.contains("open") ? "half" : "closed"; };
  let dragY = null;
  const tg = $("sheet-toggle");
  tg.style.touchAction = "none";
  tg.addEventListener("pointerdown", e => { dragY = e.clientY; tg.setPointerCapture(e.pointerId); e.preventDefault(); });
  tg.addEventListener("pointerup", e => {
    if (dragY === null) return;
    const dy = e.clientY - dragY, s0 = sheetState();
    dragY = null;
    if (dy < -25) sheetTo(s0 === "closed" ? "half" : canGrow() || s0 === "full" ? "full" : "half");
    else if (dy > 25) sheetTo(s0 === "full" ? "half" : "closed");
    else sheetTo(s0 === "half" ? (canGrow() ? "full" : "closed") : s0 === "full" ? "closed" : "half");
  });
  tg.addEventListener("pointercancel", () => { dragY = null; });
  I18N.onChange(() => { if (st) update(); });

  return { start, stop, restore, onPos, active, recenter };
})();
