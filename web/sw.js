// Service worker: the installed app opens without network.
// App files, timetable and address book: network first (fresh when online), cached copy when offline.
// Map libraries: cache first. OpenFreeMap: style JSON network first (it points to versioned tiles),
// tiles / fonts / sprites cache first (their URLs change when the data changes).
const APP = "gspns-app-__V__", TILES = "gspns-tiles-v2", MAX_TILES = 3000;
const SHELL = ["./", "index.html", "style.css", "i18n.js", "theme.js", "install.js", "raptor.js", "geocode.js", "walk.js", "live.js", "nav.js", "app.js",
  "saved.js", "follow.js", "network.json", "places.json", "walk.bin", "manifest.webmanifest", "apple-touch-icon.png", "icon-192.png",
  "vendor/leaflet.js", "vendor/leaflet.css", "vendor/maplibre-gl.js", "vendor/maplibre-gl.css", "vendor/leaflet-maplibre-gl.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)); }

async function networkFirst(req, name, ms) {
  const cache = await caches.open(name);
  const key = req.url.split("?")[0];
  try {
    const res = await Promise.race([fetch(req, { cache: "no-cache" }), timeout(ms)]);   // revalidate, never a stale HTTP copy
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key, { ignoreSearch: true }) || (req.mode === "navigate" && await cache.match("index.html"));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, name, limit, anyVersion) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreSearch: !!anyVersion });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    cache.put(req, res.clone());
    if (limit && Math.random() < 0.05) cache.keys().then(ks => { for (let i = 0; i < ks.length - limit; i++) cache.delete(ks[i]); });
  }
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.pathname.endsWith("/arr")) return;               // live arrivals: never from the cache
  if (u.origin === location.origin) {
    e.respondWith(u.pathname.includes("/vendor/") ? cacheFirst(req, APP, 0, true) : networkFirst(req, APP, 8000));
  } else if (u.hostname === "tiles.openfreemap.org") {
    e.respondWith((u.pathname.startsWith("/styles/") || u.pathname === "/planet") ? networkFirst(req, TILES, 5000) : cacheFirst(req, TILES, MAX_TILES));
  }
});
