"""Builds web/places.json: the address book for in-app search (no external geocoder at runtime).

Source: OpenStreetMap via the Overpass API (one query per build), Novi Sad and its suburbs.
  towns   [name, lat, lon]                      city / town / village points
  streets [name, town, lat, lon]                one point per street and town
  addr    [street, number, lat, lon]            house numbers
  poi     [name, town, lat, lon, alt]           named places; alt = other-language names joined by "|"
Coordinates are integers: round(lat * 1e5) - 4500000, round(lon * 1e5) - 1900000.

Run:  py -3 build_places.py      (writes web/places.json, ~3 MB, ~1 MB gzipped)
"""
import json
import math
import pathlib
import re
import time
import unicodedata
import urllib.parse
import urllib.request

HERE = pathlib.Path(__file__).parent
OUT = HERE / "web" / "places.json"
BBOX = "45.12,19.60,45.42,20.10"
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
           "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
UA = "gspns-planner-build (daily, one query)"

QUERY = f"""[out:json][timeout:240];
(
  nwr["addr:housenumber"]({BBOX});
  way["highway"]["name"]({BBOX});
  nwr["name"]["amenity"]({BBOX});
  nwr["name"]["shop"]({BBOX});
  nwr["name"]["tourism"]({BBOX});
  nwr["name"]["leisure"]({BBOX});
  nwr["name"]["office"]({BBOX});
  nwr["name"]["healthcare"]({BBOX});
  nwr["name"]["historic"]({BBOX});
  nwr["name"]["railway"="station"]({BBOX});
  nwr["name"]["building"~"university|school|hospital|church|train_station|stadium"]({BBOX});
  node["place"~"city|town|village|suburb|quarter|neighbourhood"]({BBOX});
);
out center tags;"""

SKIP_HIGHWAY = {"bus_stop", "platform", "proposed", "construction", "abandoned", "raceway"}


def fetch():
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    last = None
    for attempt in range(2):
        for url in SERVERS:
            try:
                req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=300) as r:
                    return json.loads(r.read().decode("utf-8"))["elements"]
            except Exception as e:  # try the next mirror
                last = e
                print("overpass failed:", url, e)
        time.sleep(30)
    raise RuntimeError(f"all Overpass servers failed: {last}")


def pos(e):
    if "lat" in e:
        return e["lat"], e["lon"]
    c = e.get("center")
    return (c["lat"], c["lon"]) if c else None


def enc(lat, lon):
    return round(lat * 1e5) - 4500000, round(lon * 1e5) - 1900000


def d2(a, b):
    k = math.cos(math.radians(45.25))
    return (a[0] - b[0]) ** 2 + ((a[1] - b[1]) * k) ** 2


def clean(s):
    return re.sub(r"\s+", " ", s or "").strip()


SR = dict(zip("абвгдђежзијклљмнњопрстћуфхцчџшАБВГДЂЕЖЗИЈКЛЉМНЊОПРСТЋУФХЦЧЏШ",
              ["a", "b", "v", "g", "d", "đ", "e", "ž", "z", "i", "j", "k", "l", "lj", "m", "n", "nj", "o", "p", "r", "s",
               "t", "ć", "u", "f", "h", "c", "č", "dž", "š", "A", "B", "V", "G", "D", "Đ", "E", "Ž", "Z", "I", "J", "K",
               "L", "Lj", "M", "N", "Nj", "O", "P", "R", "S", "T", "Ć", "U", "F", "H", "C", "Č", "Dž", "Š"]))


def latin(s):
    """Serbian Cyrillic -> Serbian Latin (exact, one letter to one letter)."""
    return "".join(SR.get(c, c) for c in clean(s))


def fkey(s):
    """Loose key: case, diacritics and dj/đ spelling ignored (Bulevar oslobodjenja == Bulevar oslobođenja)."""
    t = latin(s).lower().replace("đ", "d").replace("dj", "d").replace("dž", "d")
    t = unicodedata.normalize("NFD", t)
    return re.sub(r"[^a-z0-9]+", " ", "".join(c for c in t if not unicodedata.combining(c))).strip()


def nicer(a, b):
    """Of two spellings of the same name keep the one with Serbian letters and capitals."""
    sc = lambda x: (sum(c in "čćšžđČĆŠŽĐ" for c in x), sum(c.isupper() for c in x))
    return a if sc(a) >= sc(b) else b


def main():
    els = fetch()
    print("elements:", len(els))

    # towns: the place a point belongs to = nearest city/town/village
    towns = []
    for e in els:
        t = e.get("tags", {})
        if (t.get("place") in ("city", "town", "village") or t.get("name") == "Ветерник") and t.get("name"):
            p = pos(e)
            name = latin(t.get("name:sr-Latn") or t["name"])
            if p and name not in [x[0] for x in towns]:
                towns.append((name, p, 9.0 if t["place"] == "city" else 1.0))
    towns.sort(key=lambda x: (x[0] != "Novi Sad", x[0]))
    tidx = {n: i for i, (n, _, _) in enumerate(towns)}

    def town_of(p, tag=None):
        if tag and clean(tag) in tidx:
            return tidx[clean(tag)]
        # weighted nearest: the city "pulls" from farther away than a village
        return min(range(len(towns)), key=lambda i: d2(p, towns[i][1]) / towns[i][2])

    # streets from highways: one point per (name, town), the segment centre nearest to the mean
    seg = {}
    for e in els:
        t = e.get("tags", {})
        if "highway" in t and t.get("name") and t["highway"] not in SKIP_HIGHWAY and e["type"] == "way":
            p = pos(e)
            if p:
                name = latin(t.get("name:sr-Latn") or t["name"])
                k = (fkey(name), town_of(p))
                g = seg.setdefault(k, {"name": name, "pts": []})
                g["name"] = nicer(g["name"], name)
                g["pts"].append(p)
    streets, sidx = [], {}

    def add_street(name, ti, p):
        key = (fkey(name), ti)
        if key not in sidx:
            sidx[key] = len(streets)
            streets.append([name, ti, *enc(*p)])
        else:
            streets[sidx[key]][0] = nicer(streets[sidx[key]][0], name)
        return sidx[key]

    for (k, ti), g in seg.items():
        pts = g["pts"]
        m = (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        add_street(g["name"], ti, min(pts, key=lambda p: d2(p, m)))

    # house numbers
    addr, seen = [], set()
    for e in els:
        t = e.get("tags", {})
        num = clean(t.get("addr:housenumber"))
        st = latin(t.get("addr:street") or t.get("addr:place"))
        p = pos(e)
        if not (num and st and p):
            continue
        ti = town_of(p, latin(t.get("addr:city")))
        si = sidx.get((fkey(st), ti))
        if si is None:  # the street runs into the next town, or only addr:place exists
            near = [k for k in sidx if k[0] == fkey(st)]
            si = sidx[min(near, key=lambda k: d2(p, towns[k[1]][1]))] if near else add_street(st, ti, p)
        key = (si, num.lower())
        if key in seen:
            continue
        seen.add(key)
        addr.append([si, num, *enc(*p)])

    # named places
    poi, pseen = [], set()
    for e in els:
        t = e.get("tags", {})
        if "highway" in t or "place" in t and t.get("place") in ("city", "town", "village"):
            continue
        name = latin(t.get("name:sr-Latn") or t.get("name"))
        p = pos(e)
        if not name or not p:
            continue
        key = (fkey(name), round(p[0], 3), round(p[1], 3))
        if key in pseen:
            continue
        pseen.add(key)
        alts = []
        for k in ("name", "name:sr", "name:ru", "name:en", "alt_name", "old_name", "short_name"):
            v = clean(t.get(k))
            if v and fkey(v) != fkey(name) and fkey(v) not in [fkey(a) for a in alts]:
                alts.append(v)
        poi.append([name, town_of(p, latin(t.get("addr:city"))), *enc(*p), "|".join(alts)])

    out = {"built": int(time.time()), "source": "© OpenStreetMap contributors (ODbL)",
           "towns": [[n, *enc(*p)] for n, p, _ in towns], "streets": streets, "addr": addr, "poi": poi}
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(OUT)
    print(f"towns {len(towns)}, streets {len(streets)}, addresses {len(addr)}, places {len(poi)}, "
          f"{OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
