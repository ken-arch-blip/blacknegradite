#!/usr/bin/env python3
"""
Generates a PLACEHOLDER 512x512 atlas at public/assets/tileset.png using the
exact tile coordinates from 0x72's tile_list_v1.7, so the renderer can be
tested before the real art arrives.

Drop the real 0x72_DungeonTilesetII_v1.7.png in as public/assets/tileset.png
and delete this script's output — nothing else changes.
"""
import random
from PIL import Image, ImageDraw

random.seed(7)
W = H = 512
img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

STONE = (94, 84, 78)
STONE_D = (66, 58, 54)
STONE_L = (122, 110, 100)
BRICK = (150, 128, 108)
BRICK_D = (96, 80, 66)
MORTAR = (58, 48, 42)


def noise(x, y, w, h, base, amt=14, a=255):
    for iy in range(h):
        for ix in range(w):
            v = random.randint(-amt, amt)
            d.point((x + ix, y + iy), (max(0, min(255, base[0] + v)),
                                       max(0, min(255, base[1] + v)),
                                       max(0, min(255, base[2] + v)), a))


def floor_tile(x, y, cracks=0, stain=False):
    noise(x, y, 16, 16, STONE, 10)
    d.line([(x, y), (x + 15, y)], fill=STONE_D + (255,))
    d.line([(x, y), (x, y + 15)], fill=STONE_D + (255,))
    d.line([(x, y + 15), (x + 15, y + 15)], fill=(50, 44, 40, 255))
    if stain:
        for _ in range(14):
            px, py = x + random.randint(2, 13), y + random.randint(2, 13)
            d.point((px, py), (40, 34, 30, 200))
    for _ in range(cracks):
        cx, cy = x + random.randint(3, 12), y + random.randint(3, 12)
        for _ in range(5):
            nx, ny = cx + random.randint(-2, 2), cy + random.randint(-2, 2)
            d.line([(cx, cy), (nx, ny)], fill=(52, 44, 40, 255))
            cx, cy = max(x, min(x + 15, nx)), max(y, min(y + 15, ny))


def brick_tile(x, y, top=False, cap=None):
    noise(x, y, 16, 16, MORTAR, 6)
    row_h = 5
    for r in range(0, 16, row_h):
        off = 0 if (r // row_h) % 2 == 0 else 6
        bx = x - off
        while bx < x + 16:
            x0, x1 = max(x, bx), min(x + 15, bx + 10)
            if x1 > x0:
                d.rectangle([x0, y + r, x1, min(y + 15, y + r + row_h - 2)],
                            fill=BRICK + (255,))
                d.line([(x0, y + r), (x1, y + r)], fill=(178, 156, 134, 255))
            bx += 12
    if top:
        d.rectangle([x, y, x + 15, y + 4], fill=(168, 150, 128, 255))
        d.line([(x, y), (x + 15, y)], fill=(196, 178, 156, 255))
        d.line([(x, y + 4), (x + 15, y + 4)], fill=(70, 58, 48, 255))
    if cap == "l":
        d.rectangle([x, y, x + 2, y + 15], fill=(70, 58, 48, 255))
    if cap == "r":
        d.rectangle([x + 13, y, x + 15, y + 15], fill=(70, 58, 48, 255))


def blob(x, y, w, h, color, dark, eye=(250, 250, 250), bob=0, arms=True):
    """A crude humanoid stand-in: body, head, two eyes, feet."""
    cx = x + w // 2
    top = y + 1 + bob
    d.ellipse([cx - w // 3, top + h // 3, cx + w // 3, y + h - 1], fill=color + (255,))
    hr = max(2, w // 3)
    d.ellipse([cx - hr, top, cx + hr, top + hr * 2], fill=color + (255,))
    d.ellipse([cx - hr, top + hr, cx + hr, top + hr * 2], fill=dark + (255,))
    d.point((cx - hr // 2, top + hr - 1), eye + (255,))
    d.point((cx + hr // 2 - 1, top + hr - 1), eye + (255,))
    if arms:
        d.line([(cx - w // 3, top + h // 2), (x, top + h // 2 + 2)], fill=dark + (255,))
        d.line([(cx + w // 3, top + h // 2), (x + w - 1, top + h // 2 + 2)], fill=dark + (255,))
    d.line([(cx - 2, y + h - 1), (cx - 2, y + h - 1)], fill=dark + (255,))
    d.line([(cx + 1, y + h - 1), (cx + 1, y + h - 1)], fill=dark + (255,))


# ------------------------------------------------------------------ floors
for i, (fx, fy) in enumerate([(16, 64), (32, 64), (48, 64), (16, 80),
                              (32, 80), (48, 80), (16, 96), (32, 96)]):
    floor_tile(fx, fy, cracks=(0 if i < 3 else 1 if i < 6 else 2), stain=i >= 5)

# ladder / stairs / hole
floor_tile(48, 96)
d.rectangle([50, 97, 61, 110], fill=(120, 86, 48, 255))
for yy in range(99, 110, 3):
    d.line([(50, yy), (61, yy)], fill=(70, 48, 26, 255))
floor_tile(80, 192)
for yy in range(0, 16, 4):
    d.rectangle([80, 192 + yy, 95, 194 + yy], fill=(110, 100, 92, 255))
d.ellipse([96, 144, 111, 159], fill=(14, 12, 14, 255))
d.arc([96, 144, 111, 159], 0, 360, fill=(60, 52, 48, 255))

for i, sx in enumerate([16, 32, 48, 64]):
    floor_tile(sx, 192)
    hgt = [0, 3, 6, 3][i]
    if hgt:
        for tx in range(sx + 2, sx + 15, 4):
            d.polygon([(tx, 207), (tx + 2, 207), (tx + 1, 207 - hgt)],
                      fill=(200, 200, 210, 255))

# ------------------------------------------------------------------- walls
brick_tile(16, 0, top=True, cap="l")
brick_tile(32, 0, top=True)
brick_tile(48, 0, top=True, cap="r")
brick_tile(16, 16, cap="l")
brick_tile(32, 16)
brick_tile(48, 16, cap="r")

for (bx, by, col) in [(16, 32, (190, 60, 55)), (32, 32, (70, 120, 200)),
                      (16, 48, (80, 180, 110)), (32, 48, (225, 190, 70))]:
    brick_tile(bx, by)
    d.polygon([(bx + 5, by + 1), (bx + 10, by + 1), (bx + 10, by + 11),
               (bx + 7, by + 8), (bx + 5, by + 11)], fill=col + (255,))

for (hx, hy) in [(48, 32), (48, 48)]:
    brick_tile(hx, hy)
    d.ellipse([hx + 4, hy + 4, hx + 12, hy + 12], fill=(16, 14, 16, 255))

# goo
d.rectangle([64, 80, 79, 95], fill=(60, 120, 70, 255))
noise(64, 80, 16, 16, (60, 120, 70), 12)
d.rectangle([64, 96, 79, 111], fill=(40, 90, 52, 255))
noise(64, 96, 16, 16, (40, 90, 52), 10)

# bottom lip
d.rectangle([96, 128, 111, 143], fill=(38, 32, 30, 255))
d.line([(96, 128), (111, 128)], fill=(84, 72, 62, 255))

# columns
for cx in (80, 96):
    d.rectangle([cx + 3, 80, cx + 12, 127], fill=(120, 108, 96, 255))
    noise(cx + 3, 80, 10, 48, (120, 108, 96), 10)
    d.rectangle([cx + 1, 80, cx + 14, 85], fill=(158, 144, 128, 255))
    d.rectangle([cx + 1, 120, cx + 14, 127], fill=(158, 144, 128, 255))

# fountains / basins (simple lit alcoves)
for i, fx in enumerate((64, 80, 96)):
    brick_tile(fx, 0, top=True)
for row, col in ((16, (230, 120, 50)), (48, (70, 150, 230))):
    for fx in (64, 80, 96):
        brick_tile(fx, row)
        d.ellipse([fx + 5, row + 4, fx + 11, row + 13], fill=col + (255,))
    for fx in (64, 80, 96):
        brick_tile(fx, row + 16)
        d.rectangle([fx + 3, row + 22, fx + 13, row + 29], fill=col + (200,))

# ------------------------------------------------------------------- doors
d.rectangle([16, 240, 31, 271], fill=(120, 108, 96, 255))
noise(16, 240, 16, 32, (120, 108, 96), 10)
d.rectangle([64, 240, 79, 271], fill=(120, 108, 96, 255))
noise(64, 240, 16, 32, (120, 108, 96), 10)
d.rectangle([32, 224, 63, 239], fill=(120, 108, 96, 255))
noise(32, 224, 32, 16, (120, 108, 96), 10)
# closed leaf: planks
d.rectangle([32, 240, 63, 271], fill=(96, 62, 34, 255))
for px in range(33, 63, 6):
    d.line([(px, 241), (px, 270)], fill=(62, 40, 22, 255))
d.rectangle([32, 250, 63, 253], fill=(140, 128, 112, 255))
# open leaf: dark arch
d.rectangle([80, 240, 111, 271], fill=(10, 9, 12, 255))
d.arc([80, 236, 111, 268], 180, 360, fill=(140, 128, 112, 255))

# ------------------------------------------------------------------- props
# crate 288,408 16x24
d.rectangle([288, 410, 303, 431], fill=(126, 88, 48, 255))
noise(288, 410, 16, 22, (126, 88, 48), 12)
d.rectangle([288, 410, 303, 431], outline=(70, 46, 24, 255))
d.line([(288, 410), (303, 431)], fill=(80, 54, 28, 255))
d.line([(303, 410), (288, 431)], fill=(80, 54, 28, 255))
# skull
d.ellipse([290, 434, 301, 444], fill=(226, 222, 210, 255))
d.rectangle([292, 442, 299, 446], fill=(226, 222, 210, 255))
d.point((293, 438), (30, 26, 24, 255))
d.point((297, 438), (30, 26, 24, 255))
# chests
for (cx, cy, col) in [(304, 400, (110, 100, 92)), (304, 416, (150, 116, 50))]:
    d.rectangle([cx + 1, cy + 5, cx + 14, cy + 14], fill=col + (255,))
    d.rectangle([cx + 1, cy + 5, cx + 14, cy + 8], fill=(90, 72, 44, 255))
    d.point((cx + 7, cy + 9), (240, 220, 120, 255))
# flasks
for (fx, fy, col) in [(288, 336, (220, 60, 60)), (304, 336, (70, 140, 230)),
                      (288, 352, (220, 60, 60)), (304, 352, (70, 140, 230)),
                      (320, 352, (80, 200, 110)), (336, 352, (230, 200, 70))]:
    big = fy == 336
    w = 9 if big else 7
    d.ellipse([fx + 8 - w // 2, fy + 6, fx + 8 + w // 2, fy + 14], fill=col + (255,))
    d.rectangle([fx + 7, fy + 2, fx + 9, fy + 7], fill=(210, 220, 230, 255))
    d.rectangle([fx + 6, fy + 1, fx + 10, fy + 3], fill=(160, 150, 140, 255))
# coins
for i, cx in enumerate((289, 297, 305, 313)):
    w = [6, 4, 2, 4][i]
    d.ellipse([cx + (6 - w) // 2, 385, cx + (6 - w) // 2 + w - 1, 391],
              fill=(240, 200, 80, 255))
# hearts
for (hx, fill) in ((289, 1.0), (305, 0.5), (321, 0.0)):
    d.polygon([(hx + 6, 373), (hx + 2, 370), (hx, 373), (hx + 6, 381),
               (hx + 12, 373), (hx + 10, 370), (hx + 6, 373)],
              fill=(60, 30, 34, 255))
    if fill > 0:
        w = int(12 * fill)
        d.rectangle([hx, 370, hx + w, 382], fill=(220, 60, 70, 120))
# buttons / lever
for (bx, col) in ((16, (200, 70, 60)), (32, (150, 50, 44)), (48, (70, 140, 220)), (64, (50, 100, 170))):
    floor_tile(bx, 208)
    d.ellipse([bx + 3, 211, bx + 12, 220], fill=col + (255,))
floor_tile(80, 208)
d.line([(87, 220), (84, 211)], fill=(180, 170, 160, 255), width=2)
floor_tile(96, 208)
d.line([(103, 220), (107, 211)], fill=(180, 170, 160, 255), width=2)

# ----------------------------------------------------------------- enemies
def strip(x, y, w, h, color, dark, frames=8, tall=False):
    for f in range(frames):
        bob = 0 if f < 4 else (f % 2)
        blob(x + f * w if f < 4 else x + 64 + (f - 4) * w, y, w, h, color, dark, bob=bob)


# goblin 368,40 (idle) / 432,40 (run)
for f in range(4):
    blob(368 + f * 16, 40, 16, 16, (110, 160, 70), (60, 96, 40), bob=f % 2)
for f in range(4):
    blob(432 + f * 16, 40, 16, 16, (110, 160, 70), (60, 96, 40), bob=(f % 2) * 2)
# imp 368,64 / 432,64
for f in range(4):
    blob(368 + f * 16, 64, 16, 16, (190, 70, 70), (110, 40, 40), bob=f % 2)
for f in range(4):
    blob(432 + f * 16, 64, 16, 16, (190, 70, 70), (110, 40, 40), bob=(f % 2) * 2)
# skeleton 368,88 / 432,88
for f in range(4):
    blob(368 + f * 16, 88, 16, 16, (222, 220, 208), (150, 148, 140), eye=(20, 20, 24), bob=f % 2)
for f in range(4):
    blob(432 + f * 16, 88, 16, 16, (222, 220, 208), (150, 148, 140), eye=(20, 20, 24), bob=(f % 2) * 2)
# orc warrior 368,177 16x23 / 432,177
for f in range(4):
    blob(368 + f * 16, 177, 16, 23, (96, 140, 84), (54, 84, 48), bob=f % 2)
for f in range(4):
    blob(432 + f * 16, 177, 16, 23, (96, 140, 84), (54, 84, 48), bob=(f % 2) * 2)
# necromancer 368,225 16x23
for f in range(4):
    blob(368 + f * 16, 225, 16, 23, (120, 90, 180), (68, 48, 110), bob=f % 2)
# ogre 16,380 32x36 idle / 144,380 run
for f in range(4):
    blob(16 + f * 32, 380, 32, 36, (170, 128, 72), (104, 76, 40), bob=f % 2)
for f in range(4):
    blob(144 + f * 32, 380, 32, 36, (170, 128, 72), (104, 76, 40), bob=(f % 2) * 2)

img.save("public/assets/tileset.png")
print("wrote public/assets/tileset.png (PLACEHOLDER, 512x512)")
