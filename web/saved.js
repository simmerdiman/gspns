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

  const STARS = { star: "to", "next-star": "next" };            // button -> its field
  function updateStar() {
    for (const [id, which] of Object.entries(STARS)) {
      const on = place[which] && favs().some(f => same(f, place[which]));
      $(id).textContent = on ? "★" : "☆";
      $(id).title = on ? T("starOn") : T("starAdd");
    }
  }

  for (const [id, which] of Object.entries(STARS)) $(id).onclick = () => {
    const p = place[which];
    if (!p) { msg(T("pickToFirst"), true); return; }
    const i = favs().findIndex(f => same(f, p));
    if (i >= 0) { if (confirm(T("favRemove", { l: favs()[i].label }))) removeFav(i); }
    else addFav(p);
  };

  function renderFavs() {
    const list = favs(), box = $("favs");
    box.innerHTML = "";                    // the row exists only when there are favourites
    if (!list.length) { editing = false; return; }
    list.forEach((f, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "fav";
      b.innerHTML = `★ ${esc(f.label)}${editing ? ' <span class="x">✕</span>' : ""}`;
      b.title = f.name;
      b.onclick = () => {
        if (editing) { removeFav(i); return; }
        setPlace("to", { name: f.label === f.name ? f.name : `${f.label} (${f.name})`, lat: f.lat, lon: f.lon });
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
  function remember(from, to, next) {
    const places = load(K_PLACES).filter(p => !same(p, from) && !same(p, to) && !same(p, next));
    for (const p of [next, to, from]) if (p && !p.gps) places.unshift({ ...slim(p), t: Date.now() });
    save(K_PLACES, places.slice(0, 15));
    const key = p => p.gps ? "gps" : `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    const trips = load(K_TRIPS).filter(t => !(key(t.from) === key(from) && key(t.to) === key(to) && (t.next ? key(t.next) : "") === (next ? key(next) : "")));
    trips.unshift({ from: slim(from), to: slim(to), ...(next ? { next: slim(next) } : {}), t: Date.now() });
    save(K_TRIPS, trips.slice(0, 12));
    setHist(false);
  }

  // settings screen: language, theme, history, about
  function setHist(open) {
    histOpen = open;
    $("settings").hidden = !open;
    if (open) $("settings").scrollTop = 0;
    renderSettings();
    renderHistory();
  }
  $("b-set").onclick = () => setHist(!histOpen);
  $("set-back").onclick = () => setHist(false);

  function segment(box, options, current, pick) {
    box.innerHTML = "";
    for (const [value, label] of options) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.className = value === current ? "on" : "";
      b.setAttribute("aria-pressed", value === current);
      b.onclick = () => { pick(value); renderSettings(); };
      box.append(b);
    }
  }
  function renderSettings() {
    if (!histOpen) return;
    segment($("set-lang"), I18N.LANGS.map(l => [l, I18N.NAMES[l]]), I18N.lang, I18N.set);
    segment($("set-theme"), Theme.ORDER.map(m => [m, T(Theme.MODES[m])]), Theme.mode(), Theme.set);
    const s = Theme.sun(new Date()), hm = t => new Date(t).toLocaleTimeString(I18N.locale, { hour: "2-digit", minute: "2-digit" });
    $("set-note").textContent = Theme.mode() === "auto" ? T("themeAutoTip", { set: hm(s.set), rise: hm(s.rise) }) : "";
  }

  function renderHistory() {
    const trips = load(K_TRIPS), box = $("history");
    if (!histOpen) { box.innerHTML = ""; return; }
    if (!trips.length) { box.innerHTML = `<div class="set-h">${T("history")}</div><div class="hist-empty">${T("histEmpty")}</div>`; return; }
    box.innerHTML = `<div class="set-h">${T("history")} <button type="button" class="link" id="hist-clear">${T("clear")}</button></div>`;
    const list = document.createElement("div");
    list.className = "set-card";
    box.append(list);
    for (const t of trips) {
      const d = document.createElement("div");
      d.className = "hist";
      const when = new Date(t.t).toLocaleString(I18N.locale, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      d.innerHTML = `<span>${esc(placeName(t.from))} → <b>${esc(placeName(t.to))}</b>${t.next ? ` → <b>${esc(placeName(t.next))}</b>` : ""}</span><small>${when}</small>`;
      d.onclick = () => {
        setHist(false);
        if (t.from.gps) useGps(); else setPlace("from", { ...t.from });
        setPlace("to", { ...t.to });
        setNext(!!t.next, t.next && { ...t.next });
        search();
      };
      list.append(d);
    }
    $("hist-clear").onclick = ev => {
      ev.stopPropagation();
      if (confirm(T("clearConfirm"))) { save(K_TRIPS, []); save(K_PLACES, []); renderHistory(); }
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
  I18N.onChange(() => { renderFavs(); renderSettings(); renderHistory(); updateStar(); });
  return { remember, suggest, updateStar, closeHist: () => histOpen && setHist(false) };
})();
