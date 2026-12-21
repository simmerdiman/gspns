# App icon of A2B Novi Sad: thin white letters A and B joined by a dotted route with a map pin at B,
# on a blue-violet gradient. All shapes are in a 512 x 512 grid (the start screen in index.html uses the same).
# Writes apple-touch-icon.png (180), icon-192/512.png and icon-maskable-512.png into the given folder.
from PIL import Image, ImageDraw
import sys, os, math
Z = 4                                           # drawn 4 times larger, then reduced: smooth edges
S = 512 * Z
C1, C2 = (59, 108, 255), (124, 58, 237)         # gradient corners (top-left -> bottom-right)

def gradient():
    g = Image.linear_gradient("L").resize((S * 2, S * 2)).rotate(45).crop((S // 2, S // 2, S * 3 // 2, S * 3 // 2))
    return Image.composite(Image.new("RGB", (S, S), C2), Image.new("RGB", (S, S), C1), g)

def line(*p):
    out = []
    for (x0, y0), (x1, y1) in zip(p, p[1:]):
        n = max(2, int(math.hypot(x1 - x0, y1 - y0) * 2))
        out += [(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n) for i in range(n + 1)]
    return out

def half(cx, cy, r, right=True):                # half circle from its bottom to its top
    n = int(r * 7)
    return [(cx + (1 if right else -1) * r * math.sin(math.pi * i / n), cy + r * math.cos(math.pi * i / n)) for i in range(n + 1)]

def glyph():
    m = Image.new("L", (S, S), 0); d = ImageDraw.Draw(m)
    dot = lambda x, y, r, v=255: d.ellipse([(x - r) * Z, (y - r) * Z, (x + r) * Z, (y + r) * Z], fill=v)
    stroke = lambda pts, w: [dot(x, y, w / 2) for x, y in pts]
    stroke(line((72, 418), (122, 298), (172, 418)) + line((90, 378), (154, 378)), 20)                      # A
    stroke(line((350, 94), (350, 214), (394, 214)) + half(394, 183, 31) + line((394, 152), (350, 152)) +
           half(390, 123, 29) + line((390, 94), (350, 94)), 20)                                            # B
    route = line((222, 370), (306, 370)) + half(306, 313, 57) + line((306, 256), (206, 256)) + half(206, 199, 57, False) + line((206, 142), (252, 142))
    run, nxt, prev = 0, 0, route[0]
    for p in route:                                                                                         # a dot every 32 units
        run += math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p
        if run >= nxt: dot(*p, 8); nxt += 32
    dot(214, 370, 23.5); dot(214, 370, 10.5, 0)                                                            # start ring
    bez = lambda a, b, c, e: [((1-t)**3*a[0] + 3*(1-t)**2*t*b[0] + 3*(1-t)*t*t*c[0] + t**3*e[0],
                               (1-t)**3*a[1] + 3*(1-t)**2*t*b[1] + 3*(1-t)*t*t*c[1] + t**3*e[1]) for t in (i / 60 for i in range(61))]
    pin = bez((292, 170), (278, 150), (262, 137), (262, 116)) + [(292 - 30 * math.cos(math.pi * i / 90), 116 - 30 * math.sin(math.pi * i / 90)) for i in range(91)] + \
          bez((322, 116), (322, 137), (306, 150), (292, 170))
    d.polygon([(x * Z, y * Z) for x, y in pin], fill=255)
    dot(292, 116, 11, 0)
    return m

def icon(size, scale=1.0):
    bg, m = gradient(), glyph()
    if scale != 1.0:
        k = int(S * scale); small = m.resize((k, k), Image.LANCZOS)
        m = Image.new("L", (S, S), 0); m.paste(small, ((S - k) // 2, (S - k) // 2))
    bg.paste(Image.new("RGB", (S, S), (255, 255, 255)), (0, 0), m)
    return bg.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
icon(180).save(os.path.join(out, "apple-touch-icon.png"))
icon(192).save(os.path.join(out, "icon-192.png"))
icon(512).save(os.path.join(out, "icon-512.png"))
icon(512, 0.8).save(os.path.join(out, "icon-maskable-512.png"))
