# App icon "A": white route from a stop ring to a map pin on a blue-violet gradient.
# Writes apple-touch-icon.png (180), icon-192/512.png and icon-maskable-512.png into the given folder.
from PIL import Image, ImageDraw
import sys, os, math
S = 2048
C1, C2 = (40, 90, 255), (124, 58, 237)          # gradient corners (top-left -> bottom-right)

def gradient():
    g = Image.linear_gradient("L").resize((S * 2, S * 2)).rotate(45).crop((S // 2, S // 2, S * 3 // 2, S * 3 // 2))
    return Image.composite(Image.new("RGB", (S, S), C2), Image.new("RGB", (S, S), C1), g)

def bez(p0, p1, p2, p3, n=300):
    return [((1-t)**3*p0[0] + 3*(1-t)**2*t*p1[0] + 3*(1-t)*t*t*p2[0] + t**3*p3[0],
             (1-t)**3*p0[1] + 3*(1-t)**2*t*p1[1] + 3*(1-t)*t*t*p2[1] + t**3*p3[1]) for t in (i / n for i in range(n + 1))]

def glyph():
    """White glyph as an alpha mask; holes are cut (transparent) so the gradient shows through."""
    m = Image.new("L", (S, S), 0); d = ImageDraw.Draw(m)
    w = 150
    sx, sy = 560, 1500                      # start stop
    cx, cy, r = 1460, 600, 260              # pin head
    tip = (cx, cy + r * 1.75)
    end = (cx, tip[1] + 110)                # route stops just short of the pin tip
    for x, y in bez((sx, sy), (sx + 620, sy), (cx, end[1] + 330), end):
        d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=255)
    d.ellipse([sx - 230, sy - 230, sx + 230, sy + 230], fill=255)
    d.ellipse([sx - 110, sy - 110, sx + 110, sy + 110], fill=0)
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255)
    a = math.radians(35)
    d.polygon([(cx - r * math.cos(a), cy + r * math.sin(a)), (cx + r * math.cos(a), cy + r * math.sin(a)), tip], fill=255)
    d.ellipse([cx - 105, cy - 105, cx + 105, cy + 105], fill=0)
    return m

def icon(size, scale=1.0):
    bg = gradient(); m = glyph()
    if scale != 1.0:
        k = int(S * scale); small = m.resize((k, k), Image.LANCZOS)
        m = Image.new("L", (S, S), 0); m.paste(small, ((S - k) // 2, (S - k) // 2))
    bg.paste(Image.new("RGB", (S, S), (255, 255, 255)), (0, 0), m)
    return bg.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
icon(180).save(os.path.join(out, "apple-touch-icon.png"))
icon(192).save(os.path.join(out, "icon-192.png"))
icon(512).save(os.path.join(out, "icon-512.png"))
icon(512, 0.78).save(os.path.join(out, "icon-maskable-512.png"))
