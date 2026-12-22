// Navigator view for the trip mode: the map turns with me (my arrow always points up), tilted and close,
// like a car navigator. Direction comes from the phone's compass + gyroscope on foot and from GPS on the bus.
"use strict";

// ---------------------------------------------------------------- compass + gyroscope
window.Compass = (() => {
  const DECL = 5;                       // magnetic declination in Novi Sad, degrees east
  const rad = Math.PI / 180;
  const norm = a => ((a % 360) + 360) % 360;
  const diff = (a, b) => ((a - b + 540) % 360) - 180;       // a - b, -180..180
  let value = null, at = 0, offset = null, listening = false, granted = false, refused = false, hook = null;

  // Direction the phone points to, from its rotation angles. Uses the top edge and the back of the phone
  // together, so it holds from lying flat to being held upright.
  function pointing(e) {
    const A = e.alpha * rad, B = e.beta * rad, G = e.gamma * rad;
    const x = -Math.sin(A) * Math.cos(B) - (Math.cos(A) * Math.sin(G) + Math.sin(A) * Math.sin(B) * Math.cos(G));
    const y = Math.cos(A) * Math.cos(B) - (Math.sin(A) * Math.sin(G) - Math.cos(A) * Math.sin(B) * Math.cos(G));
    return norm(Math.atan2(x, y) / rad);
  }

  function onEvent(e) {
    if (e.alpha == null || e.beta == null) return;
    let h = pointing(e);
    if (typeof e.webkitCompassHeading === "number") {
      // iPhone: angles are gyroscope-smooth but start from an arbitrary zero; the compass gives the true zero.
      // It is trusted only when the phone is not held upright, and corrects the gyroscope slowly.
      if (e.webkitCompassAccuracy < 0 && offset === null) return;
      const d = diff(e.webkitCompassHeading, h);
      const flat = Math.abs(e.beta) < 55 && Math.abs(e.gamma) < 45;
      if (offset === null) offset = d;
      else if (flat && e.webkitCompassAccuracy >= 0) offset = norm(offset + diff(d, offset) * 0.04);
      h = norm(h + offset);
    } else if (!e.absolute) return;     // Android: only angles measured from north are useful
    const turn = screen.orientation ? screen.orientation.angle : window.orientation || 0;
    value = norm(h + DECL + turn);
    at = Date.now();
    if (hook) hook(value);
    window.dispatchEvent(new CustomEvent("compass", { detail: value }));       // the flat map (app.js)
  }

  function listen() {
    granted = true;
    if (listening) return;
    listening = true;
    offset = null;
    window.addEventListener("deviceorientationabsolute" in window || "ondeviceorientationabsolute" in window
      ? "deviceorientationabsolute" : "deviceorientation", onEvent);
  }

  // iPhone asks the user once and only right after a tap, so call this directly from a click
  const needsTap = () => !granted && typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function";
  function request() {
    if (typeof DeviceOrientationEvent === "undefined") return;
    if (!needsTap()) { listen(); return; }
    DeviceOrientationEvent.requestPermission().then(r => { refused = r !== "granted"; if (!refused) listen(); }).catch(() => { /* not from a tap, or refused */ });
  }
  function stop() {
    window.removeEventListener("deviceorientationabsolute", onEvent);
    window.removeEventListener("deviceorientation", onEvent);
    listening = false;
    value = null;
  }
  // on the bus GPS gives the direction: the sensors rest until the next walk
  const pause = on => { if (on) stop(); else if (granted) listen(); };
  return { request, stop, pause, onTurn: f => { hook = f; }, needsTap, refused: () => refused, norm, diff, heading: () => (value !== null && Date.now() - at < 3000 ? value : null) };
})();

// ---------------------------------------------------------------- the turning map
window.Nav = (() => {
  const { norm, diff } = Compass;
  // 2D: straight from above; 3D: from behind with a tilt and houses. The map turns with me in both.
  const VIEWS = { flat: { walk: { zoom: 17.4, pitch: 0 }, ride: { zoom: 16.6, pitch: 0 } },
    tilt: { walk: { zoom: 18, pitch: 55 }, ride: { zoom: 16.2, pitch: 50 } } };
  const view = () => VIEWS[houses ? "tilt" : "flat"][riding ? "ride" : "walk"];
  let m = null, on = false, want = false, auto = true, riding = false;
  let arrow = null, dest = null, bus = null, data = null, styleKey = "";
  let raf = 0, last = 0, drawn = null, cam = null, touching = 0, pinch = false, userZoom = null;
  let head = null, lastGps = null, moveFrom = null, padKey = "";

  // every trip opens in 2D; 3D is switched on with the button (it costs battery). The button says what it switches to.
  let houses = false;
  const btn3d = $("b3d");
  function set3d(on3d) {
    houses = on3d;
    btn3d.textContent = houses ? "2D" : "3D";
    if (m && m.getLayer("t-houses")) m.setLayoutProperty("t-houses", "visibility", houses ? "visible" : "none");
  }
  btn3d.onclick = () => {
    set3d(!houses);
    userZoom = null;
    wake();
    if (m && !auto) m.easeTo({ pitch: view().pitch, duration: 500 });      // following: the camera loop does it smoothly
  };

  const el = (cls, html) => { const d = document.createElement("div"); d.className = cls; d.innerHTML = html; return d; };
  const key = () => `${document.documentElement.dataset.theme}|${I18N.lang}`;
  const isDark = () => document.documentElement.dataset.theme === "dark";

  // ---------------------------------------------------------- open / close
  async function open() {
    want = true;
    auto = true;
    userZoom = null;
    cam = null;
    set3d(false);
    try {
      if (!await Base.webgl()) return false;                 // no WebGL: the flat map stays
      if (!m) {
        const k = key(), style = await Base.style(isDark());
        if (!want) return false;
        if (!m) create(style, k);
      }
    } catch { return false; }
    if (!want) return false;
    on = true;
    document.body.classList.add("nav3d");
    m.resize();
    restyle();
    drawn = null;
    wake();
    return true;
  }

  function close() {
    want = on = false;
    cancelAnimationFrame(raf);
    raf = 0;
    document.body.classList.remove("nav3d");
    setBus(null);
    head = lastGps = moveFrom = null;
    Compass.stop();
  }

  function create(style, k) {
    styleKey = k;
    m = new maplibregl.Map({ container: "nav-map", style, center: [19.8452, 45.2551], zoom: 15, pitch: view().pitch, maxPitch: 65,
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),        // 3x screens: less than half the pixels to draw, looks the same
      attributionControl: false, fadeDuration: 0 });
    m.on("style.load", addLayers);
    // one finger moves the map freely; two fingers only change the zoom and the map keeps following
    const box = m.getCanvasContainer();
    box.addEventListener("touchstart", e => { touching = e.touches.length; if (touching > 1) pinch = true; }, { passive: true });
    const end = e => {
      touching = e.touches.length;
      if (touching) return;
      if (pinch && auto) keepZoom();
      pinch = false;
      drawn = null;
      wake();
    };
    box.addEventListener("touchend", end, { passive: true });
    box.addEventListener("touchcancel", end, { passive: true });
    box.addEventListener("wheel", () => { if (auto) { touching = 1; clearTimeout(box._w); box._w = setTimeout(() => { touching = 0; keepZoom(); drawn = null; wake(); }, 350); } }, { passive: true });
    m.on("dragstart", e => { if (e.originalEvent && !pinch) free(); });
    m.on("rotatestart", e => { if (e.originalEvent && !pinch) free(); });
  }
  function keepZoom() { userZoom = m.getZoom(); if (cam) cam.zoom = userZoom; }
  function free() { auto = false; document.body.classList.add("nav-free"); }
  function follow() { auto = true; userZoom = null; cam = null; wake(); document.body.classList.remove("nav-free"); }

  async function restyle() {
    if (!m || !on || key() === styleKey) return;
    const k = styleKey = key();
    try { const s = await Base.style(isDark()); if (k === styleKey) m.setStyle(s, { diff: false }); } catch { /* offline: keep the old style */ }
  }

  // ---------------------------------------------------------- the route
  const EMPTY = { type: "FeatureCollection", features: [] };
  function addLayers() {
    if (m.getSource("trip")) return;
    m.setLight({ anchor: "viewport", position: [1.2, 210, 35], intensity: isDark() ? 0.3 : 0.5 });   // softer at night: walls stay visible
    // houses in 3D under the labels and the route (so they never hide the way); heights come from OpenStreetMap
    if (m.getSource("openmaptiles")) {
      // above every flat layer (the dark style draws black footprints and roads after its first labels), below the last labels
      const all = m.getStyle().layers;
      const label = all[all.findLastIndex(l => l.type !== "symbol") + 1];
      m.addLayer({ id: "t-houses", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 14.5,
        layout: { visibility: houses ? "visible" : "none" },
        filter: ["!=", ["get", "hide_3d"], true],
        paint: { "fill-extrusion-color": isDark() ? "#3f455c" : "#d9dbe6", "fill-extrusion-opacity": isDark() ? 1 : 0.8,
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0] } },
        label && label.id);
    }
    m.addSource("trip", { type: "geojson", data: data || EMPTY });
    const round = { "line-cap": "round", "line-join": "round" };
    const is = v => ["==", ["get", "k"], v];
    m.addLayer({ id: "t-walk", type: "line", source: "trip", filter: is("walk"), layout: round,
      paint: { "line-color": "#6366f1", "line-width": 5, "line-dasharray": [0.1, 2] } });
    m.addLayer({ id: "t-case", type: "line", source: "trip", filter: ["any", is("ride"), is("now")], layout: round,
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 14, 7, 18, 16], "line-opacity": 0.9 } });
    m.addLayer({ id: "t-ride", type: "line", source: "trip", filter: ["any", is("ride"), is("now")], layout: round,
      paint: { "line-color": ["get", "c"], "line-width": ["interpolate", ["linear"], ["zoom"], 14, 5, 18, 11] } });
    m.addLayer({ id: "t-stop", type: "circle", source: "trip", filter: is("stop"),
      paint: { "circle-radius": ["case", ["get", "end"], 8, 5], "circle-color": ["case", ["get", "done"], "#cccccc", "#ffffff"],
        "circle-stroke-width": 2.5, "circle-stroke-color": ["get", "c"], "circle-pitch-alignment": "map" } });
  }

  function draw(j, plan, passed, leg) {
    const f = [], ll = p => [p[1], p[0]];
    const line = (pts, props) => f.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: pts.map(ll) } });
    j.legs.forEach((l, li) => {
      if (l.type === "walk") {
        line(l.path || [pt(l.from, plan), pt(l.to, plan)], { k: li === leg ? "now" : "walk", c: "#4f46e5" });
        return;
      }
      const P = net.pats[l.p], c = lineColor(P.line);
      line(shapeSlice(P, l.from, l.to), { k: "ride", c });
      for (let i = l.from; i <= l.to; i++) {
        const s = P.stops[i], end = i === l.from || i === l.to, done = !!passed(li, i);
        f.push({ type: "Feature", properties: { k: "stop", end, done, c: done ? "#999999" : end ? "#222222" : c },
          geometry: { type: "Point", coordinates: [net.lon[s], net.lat[s]] } });
      }
    });
    data = { type: "FeatureCollection", features: f };
    riding = j.legs[leg].type === "ride" && passed(leg, j.legs[leg].from);
    if (!m) return;
    const src = m.getSource("trip");
    if (src) src.setData(data);
    const d = ll(pt("dest", plan));
    if (!dest) dest = new maplibregl.Marker({ element: el("nav-dest", "📍"), anchor: "bottom" }).setLngLat(d).addTo(m);
    else dest.setLngLat(d);
  }

  function setBus(x) {
    if (!m || !x || x.lat == null) { if (bus) { bus.remove(); bus = null; } return; }
    if (!bus) bus = new maplibregl.Marker({ element: el("bus-mark", `<div class="bus-ic">🚌<b>${esc(x.line)}</b></div>`) }).setLngLat([x.lng, x.lat]).addTo(m);
    else { bus.getElement().querySelector("b").textContent = x.line; bus.setLngLat([x.lng, x.lat]); }
  }

  // ---------------------------------------------------------- where I am heading
  // On the bus (or moving fast) GPS knows best and the last direction is kept at traffic lights;
  // on foot or standing the compass does; without a compass, the direction of the last metres walked.
  function onFix(p) {
    const raw = p.raw || p, fast = raw.speed > 2.8;
    let g = null;
    if (raw.heading != null && !isNaN(raw.heading) && raw.speed > 1.5) g = raw.heading;
    if (!moveFrom) moveFrom = { lat: p.lat, lon: p.lon };
    else if (Planner.dist(moveFrom.lat, moveFrom.lon, p.lat, p.lon) > Math.max(8, p.acc)) {
      if (g === null) {
        const K = Math.cos(p.lat * Math.PI / 180);
        g = norm(Math.atan2((p.lon - moveFrom.lon) * K, p.lat - moveFrom.lat) * 180 / Math.PI);
      }
      moveFrom = { lat: p.lat, lon: p.lon };
    }
    if (g !== null) lastGps = { h: g, fast, t: Date.now() };
    Compass.pause(riding && !!lastGps);
    wake();
  }
  function heading() {
    const c = Compass.heading();
    if (lastGps && (riding || (lastGps.fast && Date.now() - lastGps.t < 4000))) return lastGps.h;
    if (c !== null) return c;
    return lastGps ? lastGps.h : null;
  }

  // ---------------------------------------------------------- camera
  function padding() {                    // I stand in the lower part of the free space between the card and the sheet
    const H = m.getContainer().clientHeight, wide = m.getContainer().clientWidth > 760;
    const top = $("follow-card").getBoundingClientRect().bottom, bottom = wide ? 0 : $("follow-sheet").offsetHeight;
    const room = Math.max(0, H - top - bottom);
    return { top: Math.round(top + room * 0.45), bottom: Math.round(bottom + Math.min(20, room * 0.05)), left: 0, right: 0 };
  }

  // The loop runs only while something moves and draws only what can be seen; then it sleeps until
  // the compass, GPS, a finger or a button wakes it. This is what keeps the battery alive on a long trip.
  function wake() {
    if (!on || raf) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  Compass.onTurn(() => {
    if (raf || !on) return;
    const h = heading();
    if (h !== null && (head === null || Math.abs(diff(h, head)) > 1.5)) wake();
  });

  function frame(now) {
    raf = 0;
    if (!on) return;
    if (last && now - last < 25) { raf = requestAnimationFrame(frame); return; }      // never more than ~30 pictures a second
    const dt = last ? (now - last) / 1000 : 0.03;
    last = now;
    const p = me.pos;
    if (!p) { if (!cam && data) overview(); return; }
    const h = heading();
    if (h !== null && (head === null || Math.abs(diff(h, head)) > 1.5)) head = h;       // ignore hand tremble
    const v = view(), zoom = userZoom === null ? v.zoom : userZoom;
    const first = !cam || cam.over;
    if (first) cam = { lat: p.lat, lon: p.lon, brg: head || 0, zoom, pitch: v.pitch };
    const ease = T => 1 - Math.exp(-Math.min(dt, 0.5) / T);
    if (Planner.dist(cam.lat, cam.lon, p.lat, p.lon) > 400) { cam.lat = p.lat; cam.lon = p.lon; }
    const kp = ease(0.6), kb = ease(0.16), kz = ease(0.5);
    cam.lat += (p.lat - cam.lat) * kp;
    cam.lon += (p.lon - cam.lon) * kp;
    if (head !== null) cam.brg = norm(cam.brg + diff(head, cam.brg) * kb);
    cam.zoom += (zoom - cam.zoom) * kz;
    cam.pitch += (v.pitch - cam.pitch) * kz;

    if (!arrow) arrow = new maplibregl.Marker({ element: el("nav-arrow", '<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="21"/><path d="M24 9 35 36 24 30 13 36z"/></svg>'),
      rotationAlignment: "map", pitchAlignment: "map" }).setLngLat([cam.lon, cam.lat]).addTo(m);
    arrow.getElement().classList.toggle("nodir", head === null);

    const left = Planner.dist(cam.lat, cam.lon, p.lat, p.lon);
    if (left > 0.1 || (head !== null && Math.abs(diff(head, cam.brg)) > 0.2) || Math.abs(zoom - cam.zoom) > 0.003 || Math.abs(v.pitch - cam.pitch) > 0.1)
      raf = requestAnimationFrame(frame);                    // not there yet: go on, otherwise sleep

    // a shift under half a point or a quarter of a degree cannot be seen: wait until it adds up
    const pad = padding(), pk = `${pad.top}|${pad.bottom}`;
    const metre = Math.pow(2, cam.zoom) / (78271.5 * Math.cos(cam.lat * Math.PI / 180));        // points on the screen
    if (drawn && !first && pk === padKey && drawn.auto === auto && Planner.dist(cam.lat, cam.lon, drawn.lat, drawn.lon) * metre < (riding ? 1 : 0.6) &&
      Math.abs(diff(cam.brg, drawn.brg)) < 0.25 && Math.abs(cam.zoom - drawn.zoom) < 0.003 && Math.abs(cam.pitch - drawn.pitch) < 0.1) return;
    arrow.setLngLat([cam.lon, cam.lat]).setRotation(cam.brg);
    if (touching) return;
    drawn = { ...cam, auto };
    padKey = pk;
    if (!auto) return;
    m.jumpTo({ center: [cam.lon, cam.lat], bearing: cam.brg, zoom: cam.zoom, pitch: cam.pitch, padding: pad });
  }

  function overview() {                   // no position yet: show the whole trip
    const b = new maplibregl.LngLatBounds();
    for (const x of data.features) (x.geometry.type === "Point" ? [x.geometry.coordinates] : x.geometry.coordinates).forEach(c => b.extend(c));
    if (b.isEmpty()) return;
    cam = { over: true };
    m.jumpTo({ bearing: 0, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } });
    m.fitBounds(b, { padding: { top: $("follow-card").offsetHeight + 40, bottom: $("follow-sheet").offsetHeight + 40, left: 30, right: 30 }, duration: 0, maxZoom: 16 });
  }

  I18N.onChange(restyle);
  if (window.Theme) Theme.onChange(restyle);
  return { open, close, draw, setBus, onFix, follow, wake, active: () => on, state: () => ({ on, auto, riding, head, cam, map: m }) };
})();
