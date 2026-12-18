// Address search with OpenStreetMap Nominatim, straight from the browser (works on a static host).
// Novi Sad itself first (same street names exist in Temerin, Futog, ...), then the suburbs.
"use strict";

const Geo = (() => {
  const URL_ = "https://nominatim.openstreetmap.org";
  const VIEWBOX = "19.60,45.42,20.10,45.12";
  const cache = new Map();
  let last = 0;

  async function call(path, params) {
    const url = `${URL_}${path}?${new URLSearchParams(params)}`;
    if (cache.has(url)) return cache.get(url);
    const wait = 1100 - (Date.now() - last);            // Nominatim policy: max 1 request / s
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    const r = await fetch(url, { headers: { "Accept-Language": "sr-Latn" } });
    if (!r.ok) throw new Error("Nominatim " + r.status);
    const j = await r.json();
    cache.set(url, j);
    return j;
  }

  const search = q => call("/search", { q, format: "jsonv2", limit: 7, countrycodes: "rs", viewbox: VIEWBOX,
    bounded: 1, "accept-language": "sr-Latn", addressdetails: 1 });

  function town(r) {
    const a = r.address || {};
    return a.city || a.town || a.village || "";
  }

  function shortName(r) {
    const a = r.address || {};
    const road = a.road || a.pedestrian || a.square;
    const place = r.name || "";
    if (road && a.house_number) {
      const s = `${road} ${a.house_number}`;
      return place && place !== road ? `${place}, ${s}` : s;
    }
    if (place) return place + (road && road !== place ? `, ${road}` : "");
    return (r.display_name || "").split(",").slice(0, 2).map(s => s.trim()).join(", ");
  }

  // ---- Russian / Serbian Cyrillic input -> Serbian Latin (Nominatim matches c/č/ć, d/đ loosely)
  const WORDS = [   // Russian words -> what the street / place is called in Novi Sad (longest first)
    [/автовокзал\S*|автобусн\S*\s+станц\S*/g, "autobuska stanica"],
    [/железнодорожн\S*\s+вокзал\S*|ж\.?\s*д\.?\s+вокзал\S*|вокзал\S*|ж\/д/g, "železnička stanica"],
    [/бульв\S*|булевар\S*/g, "bulevar"], [/освобожд\S*/g, "oslobođenja"], [/проспект\S*/g, "bulevar"],
    [/(^|\s)(улица|ул\.?)(?=\s)/g, " "], [/площад\S*|пл\.(?=\s)/g, "trg"], [/набережн\S*/g, "kej"],
    [/рын(ок|ке|ка)\S*/g, "pijaca"], [/(петроварадинск\S*\s+)?крепост\S*/g, "Petrovaradinska tvrđava"], [/университет\S*/g, "univerzitet"],
    [/больниц\S*/g, "bolnica"], [/центр(?=\s|$)/g, "centar"], [/нов(ый|ого|ом)\s+сад\S*/g, "Novi Sad"],
  ];
  const LAT = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "ž", з: "z", и: "i", й: "j", к: "k", л: "l",
    м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "č", ш: "š", щ: "šč",
    ъ: "", ы: "i", ь: "", э: "e", ю: "ju", я: "ja", ђ: "đ", ј: "j", љ: "lj", њ: "nj", ћ: "ć", џ: "dž" };
  const hasCyr = q => /[\u0400-\u04ff]/.test(q);
  function toLatin(q) {
    let t = " " + q.toLowerCase() + " ";
    for (const [re, rep] of WORDS) t = t.replace(re, rep);
    t = t.replace(/([сц]к)(ая|ий|ой|ое)(?=\s)/g, "$1а").replace(/([сц]к)(ой|ий)(?=\s)/g, "$1и")   // Еврейская -> Jevrejska
         .replace(/ого(?=\s)/g, "ог").replace(/ова(я)(?=\s)/g, "ова")                                // Народного -> Narodnog
         .replace(/дж/g, "dj").replace(/ль(?=[аеиоуяюё\s])/g, "lj").replace(/нь(?=[аеиоуяюё\s])/g, "nj")
         .replace(/([аеиоуыэюяё\s])е/g, "$1je").replace(/[\u0400-\u04ff]/g, c => LAT[c] ?? c);
    t = t.replace(/\s+/g, " ").trim();
    return t.replace(/(^|\s)(\S)/g, (m, sp, c) => sp + c.toUpperCase());   // Title Case for nicer display
  }

  async function geocode(q) {
    let res = [];
    const cyr = hasCyr(q), lat = cyr ? toLatin(q) : q;
    if (!/novi\s*sad/i.test(lat)) res = res.concat(await search(lat + ", Novi Sad"));
    res = res.concat(await search(lat));
    if (cyr && res.length < 2) res = res.concat(await search(q + (/сад/i.test(q) ? "" : ", Novi Sad")));   // Cyrillic-named places
    const out = [], seen = new Set();
    for (const r of res) {
      const lat = +r.lat, lon = +r.lon, key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
      const t = town(r);
      // a long street comes back as several segments: keep one per street and town
      const nameKey = (r.address || {}).house_number ? null : `${shortName(r)}|${t}`;
      if (seen.has(key) || (nameKey && seen.has(nameKey))) continue;
      seen.add(key);
      if (nameKey) seen.add(nameKey);
      out.push({ name: shortName(r) + (t && t !== "Novi Sad" ? ` (${t})` : ""), full: r.display_name || "",
        lat, lon, ns: t === "Novi Sad", num: !!(r.address || {}).house_number });
    }
    out.sort((a, b) => (a.ns === b.ns ? 0 : a.ns ? -1 : 1) || (a.num === b.num ? 0 : a.num ? -1 : 1));
    return out;
  }

  async function reverse(lat, lon) {
    const r = await call("/reverse", { lat: lat.toFixed(5), lon: lon.toFixed(5), format: "jsonv2", zoom: 18,
      "accept-language": "sr-Latn", addressdetails: 1 });
    return r && !r.error ? shortName(r) : null;
  }

  return { geocode, reverse, toLatin };
})();
