#!/usr/bin/env python3
"""Draw Di-Jestor's app icons (needs Pillow): a blue square with three plan lines."""
from pathlib import Path
from PIL import Image, ImageDraw
OUT = Path(__file__).resolve().parents[1] / "icons"
OUT.mkdir(exist_ok=True)
BLUE, WHITE = (47, 85, 164, 255), (255, 255, 255, 255)

def draw(size, pad=0.0, rounded=True):
    im = Image.new("RGBA", (size, size), (0, 0, 0, 0) if rounded else BLUE)
    d = ImageDraw.Draw(im)
    if rounded:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=BLUE)
    s = size * (1 - 2 * pad) / 32
    o = size * pad
    for (x, y, w, a) in [(7, 7, 18, 255), (7, 14, 12, 215), (7, 21, 15, 175)]:
        d.rounded_rectangle([o + x * s, o + y * s, o + (x + w) * s, o + (y + 4) * s], radius=1.5 * s, fill=(255, 255, 255, a))
    return im

draw(192).save(OUT / "icon-192.png")
draw(512).save(OUT / "icon-512.png")
draw(512, pad=0.12, rounded=False).save(OUT / "icon-maskable-512.png")
draw(180, rounded=False).save(OUT / "apple-touch-icon.png")
print("icons written")
