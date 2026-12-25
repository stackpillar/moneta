"""
Moneta icon generator.

Builds every icon the app uses from one source image:
  assets/icon.png        (512, transparent rounded corners)
  assets/icon-512.png
  assets/icon.ico        (16..256, for Windows exe + window)
  assets/logo.png        (128, used by the in-app brand)
  android mipmaps        (launcher, round, adaptive foreground)
  android splash         (partrait densities)
  tools/logo-datauri.txt (base64 PNG for the inlined in-app mark)

Run:  python tools/make-icons.py
"""
import base64
import io
import os
import shutil
from datetime import datetime

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = r"D:\opencode\moneta-icon-source.jpg"
ASSETS = os.path.join(ROOT, "assets")
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")

assert os.path.exists(SRC), "source image missing"

# ---------------------------------------------------------------- back up
backup = os.path.join(ROOT, "data", "icon-backup-" + datetime.now().strftime("%Y%m%d-%H%M%S"))
os.makedirs(backup, exist_ok=True)
for name in ("icon.png", "icon-512.png", "icon.ico"):
    p = os.path.join(ASSETS, name)
    if os.path.exists(p):
        shutil.copy2(p, os.path.join(backup, name))
if os.path.isdir(RES):
    for d in sorted(os.listdir(RES)):
        if d.startswith("mipmap-") or d.startswith("drawable-port-"):
            src_dir = os.path.join(RES, d)
            dst_dir = os.path.join(backup, d)
            os.makedirs(dst_dir, exist_ok=True)
            for f in os.listdir(src_dir):
                if f.endswith(".png"):
                    shutil.copy2(os.path.join(src_dir, f), os.path.join(dst_dir, f))
print("backup ->", backup)

# ---------------------------------------------------------------- source
im = Image.open(SRC).convert("RGBA")
W, H = im.size
print("source", im.size)


def brightest_span(y):
    for x in range(W):
        r, g, b, a = im.getpixel((x, y))
        if r + g + b > 90:
            return x, W
    return 0, W


# corner radius = leftmost bright pixel on the top row (the arc starts there)
radius = brightest_span(0)[0]
if radius <= 0:
    radius = int(W * 0.235)
print("corner radius in source:", radius, f"({radius / W:.1%})")

# alpha mask: rounded square over the whole canvas
mask = Image.new("L", (W, H), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, W - 1, H - 1), radius=radius, fill=255)
master = im.copy()
master.putalpha(mask)

# dominant background colour (used for android adaptive background + splash)
bg_px = master.getpixel((int(W * 0.08), int(H * 0.5)))
bg = (bg_px[0], bg_px[1], bg_px[2], 255)
print("background colour:", bg)
BG_HEX = "#%02X%02X%02X" % (bg[0], bg[1], bg[2])


def resized(size, img=None):
    src = img if img is not None else master
    return src.resize((size, size), Image.LANCZOS)


def circular(img):
    size = img.size[0]
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse((0, 0, size - 1, size - 1), fill=255)
    out = img.copy()
    out.putalpha(m)
    return out


# ---------------------------------------------------------------- app icons
resized(512).save(os.path.join(ASSETS, "icon.png"), "PNG", optimize=True)
resized(512).save(os.path.join(ASSETS, "icon-512.png"), "PNG", optimize=True)
resized(128).save(os.path.join(ASSETS, "logo.png"), "PNG", optimize=True)
print("wrote assets/icon.png, icon-512.png, logo.png")

# Windows .ico — one file with every size Windows asks for.
ico_sizes = [16, 24, 32, 48, 64, 128, 256]
resized(256).save(os.path.join(ASSETS, "icon.ico"), format="ICO", sizes=[(s, s) for s in ico_sizes])
print("wrote assets/icon.ico", ico_sizes)

# ---------------------------------------------------------------- android launcher
DENSITIES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}

for dens, size in DENSITIES.items():
    d = os.path.join(RES, "mipmap-" + dens)
    os.makedirs(d, exist_ok=True)
    resized(size).save(os.path.join(d, "ic_launcher.png"), "PNG", optimize=True)
    circular(resized(size)).save(os.path.join(d, "ic_launcher_round.png"), "PNG", optimize=True)
    # adaptive foreground: 108dp canvas, icon at 72% (so the mask never clips the mark)
    canvas = size * 108 // 48
    fg = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
    inner = resized(int(canvas * 0.72))
    fg.alpha_composite(inner, ((canvas - inner.size[0]) // 2, (canvas - inner.size[1]) // 2))
    fg.save(os.path.join(d, "ic_launcher_foreground.png"), "PNG", optimize=True)

# adaptive background matches the icon so the crop looks seamless
bg_xml = os.path.join(RES, "values", "ic_launcher_background.xml")
if os.path.exists(bg_xml):
    with open(bg_xml, "w", encoding="utf-8") as f:
        f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
                '    <color name="ic_launcher_background">%s</color>\n</resources>\n' % BG_HEX)
    print("adaptive background ->", BG_HEX)

# ---------------------------------------------------------------- android splash
SPLASH = {
    "drawable-port-mdpi": (320, 480),
    "drawable-port-hdpi": (480, 800),
    "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600),
    "drawable-port-xxxhdpi": (1280, 1920),
}
for folder, (w, h) in SPLASH.items():
    d = os.path.join(RES, folder)
    if not os.path.isdir(d):
        continue
    canvas = Image.new("RGBA", (w, h), bg)
    mark = resized(int(w * 0.30))
    canvas.alpha_composite(mark, ((w - mark.size[0]) // 2, (h - mark.size[1]) // 2))
    canvas.convert("RGB").save(os.path.join(d, "splash.png"), "PNG", optimize=True)

# same splash at the generic drawable path if one exists
gen = os.path.join(RES, "drawable", "splash.png")
if os.path.isdir(os.path.dirname(gen)):
    canvas = Image.new("RGBA", (1280, 1920), bg)
    mark = resized(int(1280 * 0.30))
    canvas.alpha_composite(mark, ((1280 - mark.size[0]) // 2, (1920 - mark.size[1]) // 2))
    canvas.convert("RGB").save(gen, "PNG", optimize=True)
print("wrote android splashes")

# ---------------------------------------------------------------- inline mark
buf = io.BytesIO()
resized(96).save(buf, "PNG", optimize=True)
b64 = base64.b64encode(buf.getvalue()).decode("ascii")
with open(os.path.join(ROOT, "tools", "logo-datauri.txt"), "w", encoding="utf-8") as f:
    f.write("data:image/png;base64," + b64)
print("inline mark:", len(b64), "base64 chars")

# favicon: 64px data uri
buf = io.BytesIO()
resized(64).save(buf, "PNG", optimize=True)
fav = base64.b64encode(buf.getvalue()).decode("ascii")
with open(os.path.join(ROOT, "tools", "favicon-datauri.txt"), "w", encoding="utf-8") as f:
    f.write("data:image/png;base64," + fav)
print("favicon:", len(fav), "base64 chars")
print("DONE")
