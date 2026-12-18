// Favourite places and history (recent places + recent trips), kept in this browser (localStorage).
"use strict";

window.Saved = (() => {
  const K_FAV = "gspns.favs", K_PLACES = "gspns.places", K_TRIPS = "gspns.trips";
  const load = k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
  const same = (a, b) => a && b && !a.gps && !b.gps && Planner.dist(a.lat, a.lon, b.lat, b.lon) < 30;
  const slim = p => p.gps ? { gps: true, name: "Моё местоположение" } : { name: p.name, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6) };
  let editing = false;

  function favs() { return load(K_FAV); }

  function addFav(p) {
    if (!p || p.gps) return;
    const label = prompt("Название (например: Дом, Работа):", p.name);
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
    $("star").title = on ? "Уже в избранном" : "Добавить «Куда» в избранное";
  }

  $("star").onclick = () => {
    if (!place.to) { msg("Сначала выберите адрес «Куда».", true); return; }
    const i = favs().findIndex(f => same(f, place.to));
    if (i >= 0) { if (confirm(`Убрать «${favs()[i].label}» из избранного?`)) removeFav(i); }
    else addFav(place.to);
  };

  function renderFavs() {
    const list = favs(), box = $("favs");
    if (!list.length) {
      box.innerHTML = `<div class="hint">☆ — сохранить адрес «Куда» в избранное</div>`;
      return;
    }
    box.innerHTML = "";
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
    ed.textContent = editing ? "Готово" : "✎";
    ed.title = "Удалить из избранного";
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
    renderHistory();
  }

  function renderHistory() {
    const trips = load(K_TRIPS), box = $("history");
    if (!trips.length) { box.innerHTML = ""; return; }
    box.innerHTML = `<div class="hist-title">История <button type="button" class="link" id="hist-clear">очистить</button></div>`;
    for (const t of trips) {
      const d = document.createElement("div");
      d.className = "hist";
      const when = new Date(t.t).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
      d.innerHTML = `<span>${esc(t.from.name)} → <b>${esc(t.to.name)}</b></span><small>${when}</small>`;
      d.onclick = () => {
        if (t.from.gps) useGps(); else setPlace("from", { ...t.from });
        setPlace("to", { ...t.to });
        search();
      };
      box.append(d);
    }
    $("hist-clear").onclick = ev => {
      ev.stopPropagation();
      if (confirm("Очистить историю поездок и недавние адреса?")) { save(K_TRIPS, []); save(K_PLACES, []); renderHistory(); }
    };
  }

  // dropdown under an empty field: my location, favourites, recent places
  function suggest(which) {
    const items = [];
    if (which === "from") items.push({ gps: true, name: "Моё местоположение", icon: "◎" });
    for (const f of favs()) items.push({ ...f, icon: "★" });
    for (const p of load(K_PLACES)) if (!items.some(i => same(i, p))) items.push({ ...p, icon: "🕘" });
    showSugg(which, items.slice(0, 12));
  }

  renderFavs();
  renderHistory();
  updateStar();
  return { remember, suggest, updateStar };
})();
