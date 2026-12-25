"""Generate Moneta's app icon (PNG + multi-size ICO) with no external assets."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
SIZE = 1024

# Diagonal navy -> teal gradient.
start = (15, 29, 46)      # #0F1D2E
end = (14, 159, 154)      # #0E9F9A
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
px = img.load()
for y in range(SIZE):
    for x in range(SIZE):
        t = (x / SIZE * 0.55) + (y / SIZE * 0.45)
        t = max(0.0, min(1.0, t))
        px[x, y] = (
            round(start[0] + (end[0] - start[0]) * t),
            round(start[1] + (end[1] - start[1]) * t),
            round(start[2] + (end[2] - start[2]) * t),
            255,
        )

# Soft highlight in the top-right, then rounded corners.
glow = Image.new("L", (SIZE, SIZE), 0)
gdraw = ImageDraw.Draw(glow)
gdraw.ellipse((520, -360, 1500, 620), fill=90)
white = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 0))
img = Image.composite(white, img, glow.point(lambda v: v // 3))

mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle((0, 0, SIZE - 1, SIZE - 1), radius=224, fill=255)
img.putalpha(mask)

draw = ImageDraw.Draw(img)
# Inner hairline for a crafted feel.
draw.rounded_rectangle((18, 18, SIZE - 19, SIZE - 19), radius=208, outline=(255, 255, 255, 38), width=6)

font = None
for candidate in (
    r"C:\Windows\Fonts\segoeuib.ttf",
    r"C:\Windows\Fonts\seguisb.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
):
    if Path(candidate).exists():
        font = ImageFont.truetype(candidate, 560)
        break
if font is None:
    font = ImageFont.load_default()

# Centered M with a slight optical lift.
draw.text((SIZE / 2, SIZE / 2 - 26), "M", font=font, fill=(255, 255, 255, 255), anchor="mm")

# Small teal underline accent.
draw.rounded_rectangle((352, 760, 672, 790), radius=15, fill=(143, 227, 221, 230))

img.save(ASSETS / "icon.png", "PNG")
img.resize((512, 512), Image.LANCZOS).save(ASSETS / "icon-512.png", "PNG")
img.save(
    ASSETS / "icon.ico",
    format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print("Wrote", ASSETS / "icon.ico")
