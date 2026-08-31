#!/usr/bin/env python3
"""Pack the art packs into the three sheets the game loads, and emit the
coordinate map that goes with them.

    public/assets/guns.png    the nine guns, side on, aligned on a grid
    public/assets/blades.png  the eight melee weapons, upright
    public/assets/items.png   everything that can lie on the floor

Anchors matter more than the pixels here. A gun has to be held by its grip and
fire from its muzzle, and both of those are different distances into the sprite
for a pistol and for a sniper rifle — so this measures them per weapon instead
of guessing one offset for all nine. Same for blades: the hand goes on the
pommel, and the pommel is not the centre of the image.

Run:  python3 tools/build_art.py
"""
import json
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'src')
OUT = os.path.join(ROOT, 'public', 'assets')
# the source packs live in the repo so the build is reproducible from a clone
GUNS_DIR = os.path.join(SRC, 'guns')
SWORDS = os.path.join(SRC, 'swords.png')

os.makedirs(OUT, exist_ok=True)


def bbox(im):
    b = im.getbbox()
    return b if b else (0, 0, im.width, im.height)


# ----------------------------------------------------------------- the guns
# game id -> file in the pack. Picked on silhouette, not on the real firearm:
# the Sheriff has to read as a revolver at 24 pixels wide, the Operator has to
# read as "long".
GUN_MAP = [
    ('classic',  '1911_alt'),
    ('hornet',   'mac10'),
    ('spectre',  'mp5'),
    ('sheriff',  'revolver_alt'),
    ('judge',    'mossberg'),
    ('vandal',   'ak47'),
    ('recurve',  'enfield'),
    ('odin',     'scarh'),
    ('operator', 'awp'),
]


def gun_anchors(im):
    """Where the hand goes and where the round leaves.

    The muzzle is the right-most solid pixel, and the barrel line is the row it
    sits on. The grip is the lowest solid pixel in the left two thirds — on
    every gun in this pack that is the bottom of the pistol grip, which is
    exactly where a hand belongs."""
    px = im.load()
    w, h = im.size
    mx, my = 0, h // 2
    for x in range(w - 1, -1, -1):
        col = [y for y in range(h) if px[x, y][3] > 24]
        if col:
            mx = x
            my = sum(col) // len(col)
            break
    # Search a band rather than the whole left side: on a rifle the lowest
    # left-most pixel is the butt of the stock, and a hand welded to the butt
    # leaves the whole weapon sticking out in front of the player.
    x0, x1 = max(1, int(w * 0.18)), max(2, int(w * 0.58))
    gx, gy = (x0 + x1) // 2, h - 1
    best = -1
    for x in range(x0, x1):
        for y in range(h - 1, -1, -1):
            if px[x, y][3] > 24:
                if y > best:
                    best = y
                    gx, gy = x, y
                break
    return (gx, gy), (mx, my)


def build_guns():
    cells = []
    for gid, fname in GUN_MAP:
        im = Image.open(os.path.join(GUNS_DIR, fname + '.png')).convert('RGBA')
        im = im.crop(bbox(im))
        cells.append((gid, im))
    cw = max(im.width for _, im in cells)
    ch = max(im.height for _, im in cells)
    sheet = Image.new('RGBA', (cw * len(cells), ch), (0, 0, 0, 0))
    meta = {}
    for i, (gid, im) in enumerate(cells):
        ox = i * cw + (cw - im.width) // 2
        oy = (ch - im.height) // 2
        sheet.alpha_composite(im, (ox, oy))
        grip, muzzle = gun_anchors(im)
        meta[gid] = {
            'x': i * cw, 'y': 0, 'w': cw, 'h': ch,
            # anchors are relative to the cell, so the renderer never has to
            # know how the sheet was packed
            'grip': [ox - i * cw + grip[0], oy + grip[1]],
            'muzzle': [ox - i * cw + muzzle[0], oy + muzzle[1]],
        }
    sheet.save(os.path.join(OUT, 'guns.png'))
    return {'cw': cw, 'ch': ch, 'items': meta}


# --------------------------------------------------------------- the blades
# Indices into the sword pack, in the order the detector walks it. Chosen for
# silhouette at a glance: the Greataxe has to look heavy from across a room and
# the Twin Fangs have to look like nothing at all.
BLADE_MAP = [
    ('shortblade', 0),
    ('twinfangs', 12),
    ('katana', 26),
    ('spear', 157),
    ('scythe', 161),
    ('greataxe', 106),
    ('warhammer', 144),
    ('chainwhip', 91),
]


def sword_sprites():
    im = Image.open(SWORDS).convert('RGBA')
    W, H = im.size
    a = im.load()
    out = []
    for cx in range(0, W, 16):
        col = [any(a[x, y][3] > 8 for x in range(cx, min(cx + 16, W))) for y in range(H)]
        y = 0
        while y < H:
            if not col[y]:
                y += 1
                continue
            y0 = y
            while y < H and col[y]:
                y += 1
            if y - y0 >= 8:
                out.append((cx, y0, 16, y - y0))
    out.sort(key=lambda s: (s[1] // 28, s[0]))
    return im, out


def build_blades():
    src, sprites = sword_sprites()
    cells = []
    for bid, idx in BLADE_MAP:
        x, y, w, h = sprites[idx]
        im = src.crop((x, y, x + w, y + h))
        im = im.crop(bbox(im))
        cells.append((bid, im))
    cw = max(im.width for _, im in cells)
    ch = max(im.height for _, im in cells)
    sheet = Image.new('RGBA', (cw * len(cells), ch), (0, 0, 0, 0))
    meta = {}
    for i, (bid, im) in enumerate(cells):
        ox = i * cw + (cw - im.width) // 2
        oy = ch - im.height              # sit every blade on the bottom edge
        sheet.alpha_composite(im, (ox, oy))
        meta[bid] = {
            'x': i * cw, 'y': 0, 'w': cw, 'h': ch,
            # the hand grips the pommel, which is the bottom-centre of the art
            'grip': [ox - i * cw + im.width // 2, ch - 1],
            'len': im.height,
        }
    sheet.save(os.path.join(OUT, 'blades.png'))
    return {'cw': cw, 'ch': ch, 'items': meta}


# ---------------------------------------------------------------- the items
def strip(path, fw, fh, count, row=0):
    im = Image.open(path).convert('RGBA')
    return [im.crop((i * fw, row * fh, (i + 1) * fw, (row + 1) * fh)) for i in range(count)]


def tint(im, mul):
    """Recolour a sprite by scaling its channels. Keeps the shading and the
    outline intact, which a flat hue rotate does not."""
    out = im.copy()
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            px[x, y] = (
                min(255, int(r * mul[0])), min(255, int(g * mul[1])),
                min(255, int(b * mul[2])), a)
    return out


def build_items():
    rows = {}

    gold = strip(os.path.join(SRC, 'coin_gold.png'), 16, 16, 8, 0)
    blue = strip(os.path.join(SRC, 'coin_blue.png'), 16, 16, 8, 0)
    spark = strip(os.path.join(SRC, 'coin_gold.png'), 16, 16, 8, 1)[1:7]
    can = strip(os.path.join(SRC, 'canister.png'), 16, 32, 8, 0)
    torch = strip(os.path.join(SRC, 'torch_a.png'), 16, 16, 8, 0)
    torch2 = strip(os.path.join(SRC, 'torch_b.png'), 16, 16, 8, 0)
    torch3 = strip(os.path.join(SRC, 'torch_c.png'), 16, 16, 8, 0)

    # A potion reads as "drink me" instantly and a canister does not, so the
    # health and shield pickups come off the props sheet the game already
    # ships. The protocol cache is the blue coin pushed to teal, so the three
    # collectables are never confused at a glance.
    props = Image.open(os.path.join(ROOT, 'public', 'assets', 'props.png')).convert('RGBA')
    heal = props.crop((16, 16, 32, 32))
    shieldpk = props.crop((32, 16, 48, 32))
    token = props.crop((64, 0, 80, 16))
    key = props.crop((0, 32, 16, 48))
    proto = [tint(f, (0.55, 1.65, 0.95)) for f in blue]

    # the plinth a shop stall stands on: a real object in the room rather than
    # a rounded rectangle floating over the floor
    pedestal = Image.open(os.path.join(SRC, 'pedestal.png')).convert('RGBA')

    station = Image.open(os.path.join(SRC, 'station.png')).convert('RGBA')
    barrel = station.crop((32, 176, 48, 208))
    barrel = barrel.crop(bbox(barrel))

    rows['credit'] = gold
    rows['shard'] = blue
    rows['spark'] = spark
    rows['heal'] = [heal]
    rows['shieldpk'] = [shieldpk]
    rows['protocol'] = proto
    rows['torch'] = torch
    rows['torch2'] = torch2
    rows['torch3'] = torch3
    rows['key'] = [key]
    rows['token'] = [token]
    rows['barrel'] = [barrel]
    rows['canister'] = can
    rows['pedestal'] = [pedestal]

    cw = max(f.width for fs in rows.values() for f in fs)
    ch = max(f.height for fs in rows.values() for f in fs)
    ncols = max(len(fs) for fs in rows.values())
    sheet = Image.new('RGBA', (cw * ncols, ch * len(rows)), (0, 0, 0, 0))
    meta = {}
    for r, (name, frames) in enumerate(rows.items()):
        for c, f in enumerate(frames):
            sheet.alpha_composite(f, (c * cw + (cw - f.width) // 2, r * ch + (ch - f.height)))
        meta[name] = {'y': r * ch, 'n': len(frames)}
    sheet.save(os.path.join(OUT, 'items.png'))
    return {'cw': cw, 'ch': ch, 'rows': meta}


def main():
    guns = build_guns()
    blades = build_blades()
    items = build_items()
    # the station tileset ships as-is; the coordinate map lives in station.js
    Image.open(os.path.join(SRC, 'station.png')).convert('RGBA') \
        .save(os.path.join(OUT, 'station.png'))
    Image.open(os.path.join(SRC, 'liquid.png')).convert('RGBA') \
        .save(os.path.join(OUT, 'liquid.png'))

    js = ['/* Generated by tools/build_art.py — do not edit by hand. */',
          "'use strict';",
          'const ART = ' + json.dumps({
              'guns': guns, 'blades': blades, 'items': items,
          }, indent=1, sort_keys=True) + ';',
          'window.ART = ART;', '']
    with open(os.path.join(ROOT, 'public', 'artpack.js'), 'w') as fh:
        fh.write('\n'.join(js))

    print('guns   ', guns['cw'], 'x', guns['ch'], len(guns['items']))
    print('blades ', blades['cw'], 'x', blades['ch'], len(blades['items']))
    print('items  ', items['cw'], 'x', items['ch'], len(items['rows']), 'rows')


if __name__ == '__main__':
    main()
