"""Generate the app icon (build/icon.ico + icon.png) for Sky Score Editor.

Design: dark-indigo rounded square (matches the app background #0b1026) with a
vertical gradient, and a warm "candlelight" gold eighth-note — echoing Sky's
night-sky-and-candlelight palette. Drawn at 4x then downsampled for clean AA.

Run:  uv run --with pillow python build/make-icon.py
"""
from PIL import Image, ImageDraw

S = 1024  # supersample, downscale at the end for smooth anti-aliasing
GOLD = (245, 199, 88, 255)   # candlelight gold
TOP = (32, 38, 84)           # lighter indigo (top of gradient)
BOT = (11, 16, 38)           # #0b1026 app background (bottom)

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# Rounded-square background with a vertical gradient, masked to rounded corners.
radius = int(S * 0.20)
grad = Image.new("RGBA", (S, S))
gdraw = ImageDraw.Draw(grad)
for y in range(S):
    t = y / (S - 1)
    gdraw.line(
        [(0, y), (S, y)],
        fill=(
            round(TOP[0] * (1 - t) + BOT[0] * t),
            round(TOP[1] * (1 - t) + BOT[1] * t),
            round(TOP[2] * (1 - t) + BOT[2] * t),
            255,
        ),
    )
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)
img.paste(grad, (0, 0), mask)

# A few faint stars (Sky motif).
for (sx, sy, sr) in [(0.74, 0.26, 0.012), (0.82, 0.40, 0.008), (0.68, 0.16, 0.007)]:
    cx, cy, rr = int(sx * S), int(sy * S), int(sr * S)
    draw.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(230, 235, 255, 200))

# Eighth note in gold: head (ellipse) + stem + flag.
head_w, head_h = int(S * 0.28), int(S * 0.21)
hx, hy = int(S * 0.40), int(S * 0.66)
draw.ellipse([hx - head_w // 2, hy - head_h // 2, hx + head_w // 2, hy + head_h // 2], fill=GOLD)
stem_w = int(S * 0.050)
stem_x = hx + head_w // 2 - stem_w
stem_top = int(S * 0.24)
draw.rounded_rectangle([stem_x, stem_top, stem_x + stem_w, hy], radius=stem_w // 2, fill=GOLD)
draw.polygon(
    [
        (stem_x + stem_w, stem_top),
        (stem_x + stem_w + int(S * 0.18), stem_top + int(S * 0.11)),
        (stem_x + stem_w + int(S * 0.14), stem_top + int(S * 0.25)),
        (stem_x + stem_w, stem_top + int(S * 0.15)),
    ],
    fill=GOLD,
)

final = img.resize((256, 256), Image.LANCZOS)
final.save("build/icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
final.save("build/icon.png")
print("wrote build/icon.ico + build/icon.png")
