// Service worker: lets the home-screen app open without network.
// App files + timetable: network first (fresh when online), cached copy when offline.
// Leaflet library and map tiles: cache first. Geocoding is never cached here.
const APP = "gspns-app-v3", TILES = "gspns-tiles-v1", MAX_TILES = 2000;
const SHELL = ["./", "index.html", "style.css", "theme.js", "raptor.js", "geocode.js", "app.js", "saved.js", "follow.js",
  "network.json", "manifest.webmanifest", "apple-touch-icon.png", "icon-192.png",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== TILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function timeout(ms) { return new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms)); }

async function networkFirst(req) {
  const cache = await caches.open(APP);
  const key = req.url.split("?")[0];
  try {
    const res = await Promise.race([fetch(req), timeout(6000)]);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key, { ignoreSearch: true }) || (req.mode === "navigate" && await cache.match("index.html"));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req, name, limit) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === "opaque") {
    cache.put(req, res.clone());
    if (limit) cache.keys().then(ks => { for (let i = 0; i < ks.length - limit; i++) cache.delete(ks[i]); });
  }
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  if (u.origin === location.origin) e.respondWith(networkFirst(req));
  else if (u.hostname === "unpkg.com") e.respondWith(cacheFirst(req, APP));
  else if (u.hostname.endsWith("tile.openstreetmap.org")) e.respondWith(cacheFirst(req, TILES, MAX_TILES));
});
