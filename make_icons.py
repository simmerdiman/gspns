# Draws the app icon (blue square, white bus) for the PWA / iOS home screen.
from PIL import Image, ImageDraw
import sys, os
out = sys.argv[1]
def icon(size, pad=0.0):
    S = 1024
    im = Image.new("RGB", (S, S), (47, 111, 221))
    d = ImageDraw.Draw(im)
    k = 1 - 2 * pad
    def r(x0, y0, x1, y1):  # coords in a 0..1024 box, shrunk for maskable padding
        f = lambda v: S / 2 + (v - S / 2) * k
        return [f(x0), f(y0), f(x1), f(y1)]
    w = (255, 255, 255); b = (47, 111, 221)
    d.rounded_rectangle(r(232, 190, 792, 780), radius=90 * k, fill=w)          # body
    d.rounded_rectangle(r(292, 270, 732, 520), radius=40 * k, fill=b)          # windscreen
    d.rounded_rectangle(r(392, 214, 632, 246), radius=16 * k, fill=b)          # route sign
    d.ellipse(r(300, 600, 400, 700), fill=b)                                   # lights
    d.ellipse(r(624, 600, 724, 700), fill=b)
    d.rounded_rectangle(r(272, 760, 392, 850), radius=30 * k, fill=w)          # wheels
    d.rounded_rectangle(r(632, 760, 752, 850), radius=30 * k, fill=w)
    d.rounded_rectangle(r(190, 300, 232, 440), radius=18 * k, fill=w)          # mirrors
    d.rounded_rectangle(r(792, 300, 834, 440), radius=18 * k, fill=w)
    return im.resize((size, size), Image.LANCZOS)
icon(180).save(os.path.join(out, "apple-touch-icon.png"))
icon(192).save(os.path.join(out, "icon-192.png"))
icon(512).save(os.path.join(out, "icon-512.png"))
icon(512, pad=0.12).save(os.path.join(out, "icon-maskable-512.png"))
