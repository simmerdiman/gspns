"""Builds web/walk.bin: the pedestrian network of Novi Sad and its suburbs for walking directions in the app.

Source: OpenStreetMap via the Overpass API (one query per build): streets, footpaths, steps, ...
where walking is not forbidden. Graph nodes are junctions; an edge keeps its simplified shape and its
real length. Binary, little-endian varints ("zigzag" for signed values):

  "GW1"  N  E
  N x  (dlat, dlon)                     node coordinates, 1e-5 deg, delta to the previous node
  E x  (da, db, len, k, k x (dlat, dlon))
       da   = a - previous a (edges sorted by a)     db = b - a (zigzag)
       len  = length in metres                        k  = shape points between a and b,
       each a delta to the previous point (starting at node a)

Run:  py -3 build_walk.py      (writes web/walk.bin, ~0.7 MB)
"""
import json
import math
import pathlib
import time
import urllib.parse
import urllib.request

HERE = pathlib.Path(__file__).parent
OUT = HERE / "web" / "walk.bin"
BBOX = "45.12,19.60,45.42,20.10"
SERVERS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
           "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
UA = "gspns-planner-build (daily, one query)"
HW = ("footway|path|pedestrian|living_street|residential|service|unclassified|tertiary|secondary|primary|trunk|"
      "steps|cycleway|track|road|tertiary_link|secondary_link|primary_link|trunk_link|corridor|bridleway")
QUERY = f"""[out:json][timeout:240];
way["highway"~"^({HW})$"]["foot"!~"^(no|private)$"]["access"!~"^(no|private)$"]["area"!="yes"]({BBOX});
out geom qt;"""
SIMPLIFY = 3.0        # m, Douglas-Peucker tolerance for edge shapes
MIN_COMPONENT = 40    # junctions; smaller islands (private yards, isolated paths) are dropped


def fetch():
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    last = None
    for attempt in range(2):
        for url in SERVERS:
            try:
                req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=300) as r:
                    return json.loads(r.read().decode("utf-8"))["elements"]
            except Exception as e:
                last = e
                print("overpass failed:", url, e)
        time.sleep(30)
    raise RuntimeError(f"all Overpass servers failed: {last}")


K = math.cos(math.radians(45.25))


def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * K)


def seg_dist(p, a, b):
    ax, ay, bx, by, px, py = a[1] * K, a[0], b[1] * K, b[0], p[1] * K, p[0]
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
    return math.hypot(px - ax - t * dx, py - ay - t * dy) * 111320


def simplify(pts):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        best, bi = 0, -1
        for k in range(i + 1, j):
            d = seg_dist(pts[k], pts[i], pts[j])
            if d > best:
                best, bi = d, k
        if best > SIMPLIFY:
            keep[bi] = True
            stack += [(i, bi), (bi, j)]
    return [p for p, k in zip(pts, keep) if k]


def varint(out, v):
    while v >= 0x80:
        out.append((v & 0x7F) | 0x80)
        v >>= 7
    out.append(v)


def zz(v):
    return v * 2 if v >= 0 else -v * 2 - 1


def main():
    ways = [w for w in fetch() if w.get("type") == "way" and len(w.get("nodes", [])) >= 2 and w.get("geometry")]
    print("ways:", len(ways))
    use = {}
    for w in ways:
        for i, n in enumerate(w["nodes"]):
            use[n] = use.get(n, 0) + (2 if i in (0, len(w["nodes"]) - 1) else 1)
    coord = {}
    for w in ways:
        for n, g in zip(w["nodes"], w["geometry"]):
            if g:
                coord[n] = (g["lat"], g["lon"])
    # split ways at junctions into edges
    edges = []
    for w in ways:
        ns = w["nodes"]
        start = 0
        for i in range(1, len(ns)):
            if use.get(ns[i], 0) >= 2 or i == len(ns) - 1:
                pts = [coord[n] for n in ns[start:i + 1] if n in coord]
                if len(pts) >= 2 and ns[start] != ns[i]:
                    length = sum(dist(pts[k], pts[k + 1]) for k in range(len(pts) - 1))
                    edges.append((ns[start], ns[i], length, simplify(pts)[1:-1]))
                start = i
    # connected components: drop small islands
    adj = {}
    for a, b, *_ in edges:
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    comp, cid = {}, 0
    sizes = []
    for s in adj:
        if s in comp:
            continue
        stack, n = [s], 0
        comp[s] = cid
        while stack:
            u = stack.pop()
            n += 1
            for v in adj[u]:
                if v not in comp:
                    comp[v] = cid
                    stack.append(v)
        sizes.append(n)
        cid += 1
    keep = {n for n, c in comp.items() if sizes[c] >= MIN_COMPONENT}
    edges = [e for e in edges if e[0] in keep]
    # number the junctions in z-order so neighbours get close indexes (small deltas)
    def zkey(n):
        la, lo = int((coord[n][0] - 45.0) * 1e4), int((coord[n][1] - 19.5) * 1e4)
        z = 0
        for bit in range(14):
            z |= ((la >> bit) & 1) << (2 * bit + 1) | ((lo >> bit) & 1) << (2 * bit)
        return z
    nodes = sorted(keep, key=zkey)
    idx = {n: i for i, n in enumerate(nodes)}
    enc = lambda p: (round(p[0] * 1e5), round(p[1] * 1e5))

    out = bytearray(b"GW1")
    varint(out, len(nodes))
    varint(out, len(edges))
    prev = (0, 0)
    for n in nodes:
        c = enc(coord[n])
        varint(out, zz(c[0] - prev[0]))
        varint(out, zz(c[1] - prev[1]))
        prev = c
    E = sorted(((idx[a], idx[b], ln, sh) for a, b, ln, sh in edges), key=lambda e: (e[0], e[1]))
    pa = 0
    for a, b, ln, sh in E:
        varint(out, a - pa)
        pa = a
        varint(out, zz(b - a))
        varint(out, max(1, round(ln)))
        varint(out, len(sh))
        p = enc(coord[nodes[a]])
        for q in sh:
            c = enc(q)
            varint(out, zz(c[0] - p[0]))
            varint(out, zz(c[1] - p[1]))
            p = c
    tmp = OUT.with_suffix(".tmp")
    tmp.write_bytes(bytes(out))
    tmp.replace(OUT)
    print(f"junctions {len(nodes)}, edges {len(E)}, shape points {sum(len(e[3]) for e in E)}, "
          f"islands dropped {sum(1 for s in sizes if s < MIN_COMPONENT)}, {len(out) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
