// Favourite places and history (recent places + recent trips), kept in this browser (localStorage).
"use strict";

window.Saved = (() => {
  const K_FAV = "gspns.favs", K_PLACES = "gspns.places", K_TRIPS = "gspns.trips";
  const load = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
  const same = (a, b) => a && b && !a.gps && !b.gps && Planner.dist(a.lat, a.lon, b.lat, b.lon) < 30;
  const slim = p => p.gps ? { gps: true, name: "" } : { name: p.name, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) };
  let editing = false, histOpen = false;

  function favs() { return load(K_FAV); }

  function addFav(p) {
    if (!p || p.gps) return;
    const label = prompt(T("favPrompt"), p.name);
    if (label === null) return;
    const list = favs().filter(f => !same(f, p));
    list.push({ ...slim(p), label: label.trim() || p.name });
    save(K_FAV, list);
    renderFavs(); updateStar();
  }

  function removeFav(i) {
    const list = favs();
    list.splice(i, 1);
    save(K_FAV, list);
    renderFavs(); updateStar();
  }

  function updateStar() {
    const on = place.to && favs().some(f => same(f, place.to));
    $("star").textContent = on ? "★" : "☆";
    $("star").title = on ? T("starOn") : T("starAdd");
  }

  $("star").onclick = () => {
    if (!place.to) { msg(T("pickToFirst"), true); return; }
    const i = favs().findIndex(f => same(f, place.to));
    if (i >= 0) { if (confirm(T("favRemove", { l: favs()[i].label }))) removeFav(i); }
    else addFav(place.to);
  };

  function renderFavs() {
    const list = favs(), box = $("favs");
    box.innerHTML = "";
    if (load(K_TRIPS).length) {            // history: a small button, the list opens only on demand
      const h = document.createElement("button");
      h.type = "button";
      h.className = "fav edit hist-btn" + (histOpen ? " on" : "");
      h.textContent = "🕘";
      h.title = T("history");
      h.onclick = () => { histOpen = !histOpen; renderFavs(); renderHistory(); };
      box.append(h);
    }
    if (!list.length) {
      box.insertAdjacentHTML("beforeend", `<div class="hint">${T("favHint")}</div>`);
      return;
    }
    list.forEach((f, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fav";
      b.innerHTML = `★ ${esc(f.label)}${editing ? ' <span class="x">✕</span>' : ""}`;
      b.title = f.name;
      b.onclick = () => {
        if (editing) { removeFav(i); return; }
        setPlace("to", { name: f.label === f.name ? f.name : `${f.label} (${f.name})`, lat: f.lat, lon: f.lon });
        search();
      };
      box.append(b);
    });
    const ed = document.createElement("button");
    ed.type = "button";
    ed.className = "fav edit";
    ed.textContent = editing ? T("done") : "✎";
    ed.title = T("favEdit");
    ed.onclick = () => { editing = !editing; renderFavs(); };
    box.append(ed);
  }

  // called after every search: remembers both places and the trip
  function remember(from, to) {
    const places = load(K_PLACES).filter(p => !same(p, from) && !same(p, to));
    for (const p of [to, from]) if (!p.gps) places.unshift({ ...slim(p), t: Date.now() });
    save(K_PLACES, places.slice(0, 15));
    const key = p => p.gps ? "gps" : `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    const trips = load(K_TRIPS).filter(t => !(key(t.from) === key(from) && key(t.to) === key(to)));
    trips.unshift({ from: slim(from), to: slim(to), t: Date.now() });
    save(K_TRIPS, trips.slice(0, 12));
    histOpen = false;
    renderFavs();
    renderHistory();
  }

  function renderHistory() {
    const trips = load(K_TRIPS), box = $("history");
    if (!trips.length || !histOpen) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="hist-title">${T("history")} <button type="button" class="link" id="hist-clear">${T("clear")}</button></div>`;
    for (const t of trips) {
      const d = document.createElement("div");
      d.className = "hist";
      const when = new Date(t.t).toLocaleString(I18N.locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      d.innerHTML = `<span>${esc(placeName(t.from))} → <b>${esc(placeName(t.to))}</b></span><small>${when}</small>`;
      d.onclick = () => {
        histOpen = false; renderFavs(); renderHistory();
        if (t.from.gps) useGps(); else setPlace("from", { ...t.from });
        setPlace("to", { ...t.to });
        search();
      };
      box.append(d);
    }
    $("hist-clear").onclick = ev => {
      ev.stopPropagation();
      if (confirm(T("clearConfirm"))) { save(K_TRIPS, []); save(K_PLACES, []); histOpen = false; renderFavs(); renderHistory(); }
    };
  }

  // dropdown under an empty field: my location, favourites, recent places
  function suggest(which) {
    const items = [];
    if (which === "from") items.push({ gps: true, icon: "◎", sub: "" });
    const f = favs();
    if (f.length) items.push({ title: T("favs") });
    for (const x of f) items.push({ ...x, icon: "★", sub: x.label !== x.name ? x.name : "" });
    const rec = load(K_PLACES).filter(p => !f.some(x => same(x, p))).slice(0, 10);
    if (rec.length) items.push({ title: T("recent") });
    for (const p of rec) items.push({ ...p, icon: "🕘", sub: "" });
    showSugg(which, items);
  }

  renderFavs();
  renderHistory();
  updateStar();
  I18N.onChange(() => { renderFavs(); renderHistory(); updateStar(); });
  return { remember, suggest, updateStar };
})();
