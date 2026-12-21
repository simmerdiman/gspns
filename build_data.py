"""Builds web/network.json from the official JGSP Novi Sad site (www.gspns.co.rs, http only).

Sources (all official):
  /red-voznje/lista-linija   - lines of the city (rvg) and suburban (rvp) timetable
  /red-voznje/ispis-polazaka - departures from the terminus, direction A and B, per day type
  /mreza                     - network map: route variants (id, code like 4A / 1GLB)
  /mreza-get-stajalista-tacke?linija=<id> - stops of a variant with coordinates
  /mreza-get-linija-tacke?linija=<id>     - route polyline of a variant

GSP publishes departures from the first stop only. Times at the other stops are
estimated from the distance along the route (marked "~" in the app).

Run:  py -3 build_data.py
"""
import concurrent.futures as cf
import datetime as dt
import html
import json
import math
import pathlib
import re
import time
import urllib.parse
import urllib.request

BASE = "http://www.gspns.co.rs"
HERE = pathlib.Path(__file__).parent
OUT = HERE / "web" / "network.json"
DAYS = ["R", "S", "N", "P"]           # radni dan, subota, nedelja, praznik
UA = "Mozilla/5.0 (GspNS personal planner)"

# speed model for the estimated times between stops
CENTER = (45.2551, 19.8452)
SPEED_CITY = 22 / 3.6                  # m/s, running speed in town
SPEED_OUT = 40 / 3.6                   # m/s, between villages
DWELL = 20                             # s per intermediate stop
MAX_STOP_OFF = 120                     # m, stop farther from the polyline is dropped


def get(path, **params):
    url = BASE + path
    if params:
        url += "?" + urllib.parse.urlencode(params, doseq=True)
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode("utf-8", "replace")
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2 + attempt * 3)


def json_body(text):
    i = text.find("[")
    return json.loads(text[i:]) if i >= 0 else []


def dist(a, b):
    """metres between (lat, lon) points (equirectangular, fine inside a city)."""
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    dx = (b[1] - a[1]) * 111320 * k
    dy = (b[0] - a[0]) * 110540
    return math.hypot(dx, dy)


# ---------------------------------------------------------------- timetable
def timetable_options():
    page = get("/red-voznje/gradski")
    vaziod = re.findall(r'<option value="(\d{4}-\d\d-\d\d)"', page)
    return sorted(set(vaziod))


def line_list(rv, vaziod, dan):
    t = get("/red-voznje/lista-linija", rv=rv, vaziod=vaziod, dan=dan)
    out = []
    for val, label in re.findall(r'<option value="([^"]*)">([^<]*)</option>', t):
        label = html.unescape(label).strip()
        name = label.split(" ", 1)[0]
        out.append((val, name, label))
    return out


TOKEN = re.compile(r"<b>(\d\d)</b>|<span class='([^']*)'>(\d\d)<b>([^<]*)</b>")


def parse_departures(t):
    """-> (headA, headB, {"A": [(min, marker)], "B": [...]}, footnote)"""
    heads = re.findall(r"<th>[^:<]*:\s*([^<]*)</th>", t)
    res = {"A": [], "B": []}
    parts = re.split(r"<!--smer ([AB])-->", t)
    for i in range(1, len(parts), 2):
        d, body = parts[i], parts[i + 1]
        body = body.split("</td>", 1)[0]
        hour, prev = None, -1
        for h, cls, m, mark in TOKEN.findall(body):
            if h:
                hour = int(h)
                if hour < prev:            # 00 after 23 -> next day
                    hour += 24
                prev = hour
            elif hour is not None:
                res[d].append((hour * 60 + int(m), mark.strip()))
    foot = re.search(r"<!--komentar-->(.*?)<br", t, re.S)
    foot = html.unescape(foot.group(1)).strip() if foot else ""
    heads = [html.unescape(h).strip() for h in heads] + ["", ""]
    return heads[0], heads[1], res, foot


# ---------------------------------------------------------------- network map
def map_variants():
    page = get("/mreza")
    out = []
    for vid, kind, title, code in re.findall(
            r'<a id="(\d+)" data-toggle="tooltip" class="button-linija (\w+)[^"]*" title="([^"]*)"\s*>([^<]+)</a>', page):
        out.append({"id": int(vid), "kind": kind, "title": html.unescape(title).strip(), "code": code.strip()})
    return out


def variant_geometry(v):
    try:
        return _variant_geometry(v)
    except Exception as e:                 # some variants answer HTTP 500 on the site
        print("  no geometry for", v["code"], v["id"], e)
        return [], []


def _variant_geometry(v):
    shape = []
    for p in json_body(get("/mreza-get-linija-tacke", linija=v["id"])):
        p = p.strip()
        if "," in p:
            la, lo = p.split(",")[:2]
            try:
                shape.append((float(la), float(lo)))
            except ValueError:
                pass
    stops = []
    for s in json_body(get("/mreza-get-stajalista-tacke", linija=v["id"])):
        f = s.split("|")
        if len(f) < 4:
            continue
        try:
            lon, lat = float(f[1]), float(f[2])
        except ValueError:
            continue
        stops.append({"name": f[3].strip(), "lat": lat, "lon": lon})
    return shape, stops


def project(shape, cum, p):
    """-> (arc length of the nearest point on the polyline, distance to it, side: <0 right, >0 left)."""
    best = (1e18, 0.0, 0.0)
    k = math.cos(math.radians(p[0]))
    px, py = p[1] * 111320 * k, p[0] * 110540
    for i in range(len(shape) - 1):
        ax, ay = shape[i][1] * 111320 * k, shape[i][0] * 110540
        bx, by = shape[i + 1][1] * 111320 * k, shape[i + 1][0] * 110540
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
        qx, qy = ax + t * dx, ay + t * dy
        d = math.hypot(px - qx, py - qy)
        if d < best[0] - 1e-6:
            best = (d, cum[i] + t * math.sqrt(L2), dx * (py - ay) - dy * (px - ax))
    return best[1], best[0], best[2]


def cumulative(shape):
    cum = [0.0]
    for i in range(1, len(shape)):
        cum.append(cum[-1] + dist(shape[i - 1], shape[i]))
    return cum


def order_stops(shape, stops):
    """Stops sorted along the route, with their arc position (m).
    The site draws some polylines backwards; traffic is right-hand, so if most stops lie
    left of the line, the line is reversed (shape is reversed in place)."""
    if len(shape) < 2:
        return []
    uniq = {}
    for s in stops:                          # the site lists some stops 2-4 times
        uniq.setdefault((s["name"], round(s["lat"], 5), round(s["lon"], 5)), s)
    stops = list(uniq.values())
    cum = cumulative(shape)
    right = left = 0
    for s in stops:
        _, off, side = project(shape, cum, (s["lat"], s["lon"]))
        if 2 < off < 60:
            right += side < 0
            left += side > 0
    if left >= 3 and left > 1.5 * right:
        shape.reverse()
        cum = cumulative(shape)
    placed = []
    for s in stops:
        arc, off, _ = project(shape, cum, (s["lat"], s["lon"]))
        if off <= MAX_STOP_OFF:
            placed.append((arc, s))
    placed.sort(key=lambda x: x[0])
    # loops: the terminal stop near the end of the polyline is also the first stop
    if placed and dist(shape[0], shape[-1]) < 150:
        first = placed[0][1]
        if dist((first["lat"], first["lon"]), shape[0]) > 150:
            for j, (arc, s) in enumerate(placed):
                if dist((s["lat"], s["lon"]), shape[0]) < 150:
                    placed.insert(0, placed.pop(j))
                    placed[0] = (0.0, placed[0][1])
                    break
    return placed


def offsets(placed):
    """seconds from the first stop for each stop (estimated)."""
    out = [0]
    for i in range(1, len(placed)):
        a, b = placed[i - 1][1], placed[i][1]
        d = max(0.0, placed[i][0] - placed[i - 1][0])
        out_town = dist((a["lat"], a["lon"]), CENTER) > 6000 and dist((b["lat"], b["lon"]), CENTER) > 6000
        sp = SPEED_OUT if out_town else SPEED_CITY
        out.append(out[-1] + d / sp + DWELL)
    return [int(round(x)) for x in out]


def simplify(shape, tol=8.0):
    """Douglas-Peucker in metres, keeps the map light."""
    if len(shape) < 3:
        return shape
    keep = [0, len(shape) - 1]
    stack = [(0, len(shape) - 1)]
    k = math.cos(math.radians(shape[0][0]))

    def xy(p):
        return p[1] * 111320 * k, p[0] * 110540
    while stack:
        a, b = stack.pop()
        ax, ay = xy(shape[a])
        bx, by = xy(shape[b])
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-9
        idx, dmax = None, tol
        for i in range(a + 1, b):
            px, py = xy(shape[i])
            d = abs(dy * (px - ax) - dx * (py - ay)) / L
            if d > dmax:
                idx, dmax = i, d
        if idx is not None:
            keep.append(idx)
            stack += [(a, idx), (idx, b)]
    return [[round(shape[i][0], 5), round(shape[i][1], 5)] for i in sorted(set(keep))]


# ---------------------------------------------------------------- matching
def variant_for(codes, name, mark, d):
    """Map a timetable departure (line name, marker, direction) to a map variant code."""
    cands = []
    m = mark.upper()
    if m:
        cands.append(name + m + d)
        if m.startswith("NR") and len(m) > 2:     # NR = low-floor with ramp, the rest is the route
            m2 = m[2:]
            cands.append(name + m2 + d)
            cands += sorted(c for c in codes if c.startswith(name + m2) and c.endswith(d)
                            and len(c) > len(name) + 1)
        cands += sorted(c for c in codes if c.startswith(name + m) and c.endswith(d))
    cands.append(name + d)
    if name.endswith(d):
        cands.append(name)
    # last resort: any variant of this line in this direction (e.g. 10 [MR] -> 10ALMB)
    cands += sorted(c for c in codes if c.startswith(name) and c.endswith(d)
                    and len(c) > len(name) and not c[len(name)].isdigit())
    for c in cands:
        if c in codes:
            return c
    return None


NSMART_STATIONS = "https://online.nsmart.rs/sr/AnnouncementForStation/getAllStations"


def apply_run_times(patterns, stop_list):
    """correct the distance-based times with run_times.json: ready times per direction while its stop list is
    unchanged, otherwise the average correction for city / suburban lines."""
    f = HERE / "run_times.json"
    if not f.exists():
        return
    rt = json.loads(f.read_text(encoding="utf-8"))
    ready = 0
    for p in patterns:
        known = rt["lines"].get(p["code"])
        if known and known["stops"] == [stop_list[i][0] for i in p["stops"]]:
            p["offs"] = known["offs"]
            ready += 1
            continue
        num = re.match(r"\d+", p["line"])
        k = rt["factor"]["city" if p["kind"] == "g" and num and int(num.group()) < 20 else "suburban"]
        p["offs"] = [round(x * k) for x in p["offs"]]
    print(f"run times: {ready} of {len(patterns)} directions, the rest by the average correction")


def nsmart_ids(stop_list):
    """NSmart station id for every stop (0 = none): the official passenger app's stop list, used for live
    arrivals. Same name within 120 m, else the nearest station within 40 m. One request per build."""
    import unicodedata
    try:
        req = urllib.request.Request(NSMART_STATIONS, data=b"", method="POST", headers={
            "User-Agent": UA, "X-Requested-With": "XMLHttpRequest", "Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=90) as r:
            stations = json.loads(r.read().decode("utf-8"))
    except Exception as e:
        print("nsmart station list failed:", e)
        return []

    def key(s):
        t = unicodedata.normalize("NFD", s.lower().replace("đ", "d"))
        return re.sub(r"[^a-z0-9]", "", "".join(c for c in t if not unicodedata.combining(c)))

    pts = []
    for x in stations:
        try:
            c = x["coordinates"]
            pts.append((int(x["id"]), key(x["name"]), float(c["latitude"]), float(c["longitude"])))
        except (KeyError, TypeError, ValueError):
            continue
    out = []
    for name, la, lo in stop_list:
        near = sorted((dist((la, lo), (p[2], p[3])), p) for p in pts)[:5]
        same = [p for dd, p in near if dd < 120 and p[1] == key(name)]
        out.append(same[0][0] if same else near[0][1][0] if near and near[0][0] < 40 else 0)
    print(f"nsmart: {sum(1 for x in out if x)} of {len(out)} stops matched")
    return out


def build():
    t0 = time.time()
    variants = map_variants()
    print(len(variants), "map variants")
    with cf.ThreadPoolExecutor(4) as ex:
        geoms = list(ex.map(variant_geometry, variants))
    by_code = {}
    for v, (shape, stops) in zip(variants, geoms):
        if v["code"] in by_code:
            continue
        v["shape"], v["raw_stops"] = shape, stops
        by_code[v["code"]] = v

    # stops table
    stop_ids, stop_list = {}, []

    def stop_index(s):
        key = (s["name"], round(s["lat"], 5), round(s["lon"], 5))
        if key not in stop_ids:
            stop_ids[key] = len(stop_list)
            stop_list.append([s["name"], round(s["lat"], 6), round(s["lon"], 6)])
        return stop_ids[key]

    patterns, pat_of = [], {}

    def pattern(code, line, kind):
        if code in pat_of:
            return pat_of[code]
        v = by_code[code]
        placed = order_stops(v["shape"], v["raw_stops"])
        if len(placed) < 2:
            pat_of[code] = None
            return None
        patterns.append({
            "code": code, "line": line, "kind": kind, "head": v["title"],
            "stops": [stop_index(s) for _, s in placed],
            "offs": offsets(placed),
            "shape": simplify(v["shape"]),
        })
        pat_of[code] = len(patterns) - 1
        return pat_of[code]

    calendars, missing = [], set()
    for vaziod in timetable_options():
        cal = {"from": vaziod, "days": {}}
        jobs = []
        for rv in ("rvg", "rvp"):
            for dan in DAYS:
                for val, name, label in line_list(rv, vaziod, dan):
                    jobs.append((rv, dan, val, name, label))

        def fetch(j):
            rv, dan, val, name, label = j
            return j, parse_departures(get("/red-voznje/ispis-polazaka", rv=rv, vaziod=vaziod, dan=dan,
                                           **{"linija[]": val}))
        with cf.ThreadPoolExecutor(4) as ex:
            results = list(ex.map(fetch, jobs))
        for (rv, dan, val, name, label), (ha, hb, deps, foot) in results:
            trips = cal["days"].setdefault(dan, [])
            for d in "AB":
                for minute, mark in deps[d]:
                    code = variant_for(by_code, name, mark, d)
                    if code is None:
                        missing.add(f"{name} {d} [{mark}]")
                        continue
                    p = pattern(code, name, "p" if rv == "rvp" else "g")
                    if p is None:
                        missing.add(f"{name} {d} [{mark}] no stops")
                        continue
                    trips.append([p, minute * 60])
        for dan in cal["days"]:
            cal["days"][dan].sort(key=lambda x: (x[0], x[1]))
        calendars.append(cal)
        print(vaziod, {d: len(v) for d, v in cal["days"].items()}, "trips")

    apply_run_times(patterns, stop_list)
    data = {
        "built": int(time.time()),
        "source": BASE,
        "stops": stop_list,
        "ns": nsmart_ids(stop_list),
        "patterns": patterns,
        "calendars": calendars,
        "missing": sorted(missing),
    }
    OUT.parent.mkdir(exist_ok=True)
    tmp = OUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(OUT)
    print(f"{len(stop_list)} stops, {len(patterns)} patterns, {len(missing)} unmatched, "
          f"{time.time() - t0:.0f} s -> {OUT}")
    return data


if __name__ == "__main__":
    build()
