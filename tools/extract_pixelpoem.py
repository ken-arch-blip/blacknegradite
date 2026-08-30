#!/usr/bin/env python3
"""
Recover native-resolution art from the Pixel Poem dungeon pack previews.

The files we were handed are promo images, not the pack's tilesheets — but they
are clean nearest-neighbour upscales (the scene GIF is exactly 3x, the character
sheet exactly 4x), so downscaling by that factor returns the original pixels
with nothing lost. This script does that, keys the floor out from behind each
prop, and writes two atlases plus the coordinate table the client reads.

Outputs:
    public/assets/props.png    16x16 props and dressing, on transparent
    public/assets/chars.png    16x16 characters, 2 idle frames each
    public/pixelpoem.js        the coordinate table
"""
import os
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
UP = os.environ.get('PP_UPLOADS', '/root/.claude/uploads/412cfb64-2530-5b8d-b301-105e4de8e8f2')
SCENE = os.path.join(UP, '4082cf1e-image.gif')
CHARS = os.path.join(UP, '6d537899-image.png')
OUT = os.path.join(ROOT, 'public', 'assets')

TS = 16
FLOOR = {(61, 37, 59), (54, 32, 48), (37, 19, 26)}   # floor, floor speckle, void
# Props hung on a wall come out of the scene with brickwork behind them, which
# looks wrong once they are standing in one of our own rooms, so those tiles get
# the masonry keyed out too.
WALL = {(84, 55, 64), (110, 74, 72), (79, 55, 64), (76, 47, 73),
        (66, 44, 59), (120, 81, 79), (95, 62, 68), (101, 67, 70)}
# the preview draws selection corners on the animated entities
MARKS = {(188, 76, 81), (98, 171, 212), (255, 255, 255)}


def load_scene_frames():
    """The GIF is a 3x upscale of a 256x256 scene, animated over 4 frames."""
    gif = Image.open(SCENE)
    out = []
    for i in range(gif.n_frames):
        gif.seek(i)
        out.append(gif.convert('RGBA').resize((256, 256), Image.NEAREST))
    return out


def key_floor(tile, wall=False):
    """Drop the dungeon floor from behind a prop so it can sit on our own floors."""
    a = np.array(tile)
    rgb = a[:, :, :3]
    mask = np.zeros(a.shape[:2], bool)
    for c in (FLOOR | WALL) if wall else FLOOR:
        mask |= (rgb[:, :, 0] == c[0]) & (rgb[:, :, 1] == c[1]) & (rgb[:, :, 2] == c[2])
    a[mask] = (0, 0, 0, 0)
    return Image.fromarray(a)


# name -> (gx, gy) in the 16x16 scene grid. Anything with more than one entry is
# an animation, one cell per GIF frame at the same coordinate.
PROPS = {
    # treasure
    'chest_gold':   (8, 14),
    'chest_shut':   (1, 7),
    'chest_open':   (1, 8),
    'ingot':        (6, 2),
    'coin':         (7, 2),
    # shop / rest
    'shelf_a':      (13, 9),
    'shelf_b':      (14, 9),
    'crate_a':      (13, 8),
    'crate_b':      (14, 8),
    'potion_red':   (3, 9),
    'potion_blue':  (12, 9),
    # forge
    'bench':        (7, 13),
    'sword':        (7, 12),
    'ladder':       (12, 8),
    # vault
    'gate_l':       (7, 11),
    'gate_r':       (8, 11),
    'key':          (13, 7),
    # curse / ambush dressing
    'horn':         (5, 8),
    'skull':        (9, 12),
    'bone':         (6, 14),
    'web_a':        (9, 2),
    'web_b':        (1, 9),
    # elite / challenge
    'banner':       (2, 6),
    'flag':         (14, 7),
    'candle':       (3, 7),
}

# these are mounted on masonry in the source scene
ON_WALL = {'key', 'banner', 'flag',
           'shelf_a', 'shelf_b', 'crate_a', 'crate_b', 'gate_l', 'gate_r',
           'torch', 'candlelit', 'ingot', 'coin', 'web_a'}

# these live in the animated frames
ANIM = {
    'torch':   (6, 3),
    'brazier': (4, 7),
    'candlelit': (12, 7),
}

# enemies pulled from the scene rather than the character sheet
SCENE_MOBS = {
    'skeleton': (7, 7),
    'wisp':     (8, 7),
    'goblin':   (2, 8),
    'wraith':   (7, 9),
}

# The character sheet is 7 columns x 4 rows: rows 0-1 are idle frame A, rows 2-3
# frame B, so each character is (col, row) and (col, row + 2).
CHAR_NAMES = [
    ['pale_a', 'scout', 'elder', 'ranger', 'blade', 'pale_b', 'pale_c'],
    ['flame', 'skull', 'cultist_a', 'cultist_b', 'bones_a', 'bones_b', 'bones_c'],
]


def strip_brackets(tile):
    """The preview draws selection corners on the animated cells; clear only the
    corner pixels that are bracket-coloured, leaving anything the sprite drew."""
    a = np.array(tile)
    for (y0, x0) in ((0, 0), (0, 12), (12, 0), (12, 12)):
        for y in range(y0, min(y0 + 4, TS)):
            for x in range(x0, min(x0 + 4, TS)):
                if tuple(int(v) for v in a[y, x, :3]) in MARKS:
                    a[y, x] = (0, 0, 0, 0)
    return Image.fromarray(a)


def grid_atlas(cells, cols):
    """cells: list of (name, PIL tile). Returns (image, {name: [x, y]})."""
    rows = (len(cells) + cols - 1) // cols
    img = Image.new('RGBA', (cols * TS, rows * TS), (0, 0, 0, 0))
    table = {}
    for i, (name, tile) in enumerate(cells):
        x, y = (i % cols) * TS, (i // cols) * TS
        img.paste(tile, (x, y))
        table[name] = [x, y]
    return img, table


def main():
    os.makedirs(OUT, exist_ok=True)
    frames = load_scene_frames()

    def cut(frame, gx, gy):
        return frame.crop((gx * TS, gy * TS, gx * TS + TS, gy * TS + TS))

    cells = []
    for name, (gx, gy) in PROPS.items():
        cells.append((name, key_floor(cut(frames[0], gx, gy), name in ON_WALL)))
    for name, (gx, gy) in SCENE_MOBS.items():
        cells.append((name, strip_brackets(key_floor(cut(frames[0], gx, gy)))))
    for name, (gx, gy) in ANIM.items():
        for f in range(len(frames)):
            cells.append((f'{name}{f}', key_floor(cut(frames[f], gx, gy), name in ON_WALL)))

    props, ptable = grid_atlas(cells, 8)
    props.save(os.path.join(OUT, 'props.png'))

    # ---- characters
    ch = Image.open(CHARS).convert('RGBA').crop((32, 128, 480, 384)).resize((112, 64), Image.NEAREST)
    ccells = []
    for row, names in enumerate(CHAR_NAMES):
        for col, name in enumerate(names):
            for f, src_row in enumerate((row, row + 2)):
                t = ch.crop((col * TS, src_row * TS, col * TS + TS, src_row * TS + TS))
                ccells.append((f'{name}{f}', strip_brackets(key_floor(t))))
    chars, ctable = grid_atlas(ccells, 8)
    chars.save(os.path.join(OUT, 'chars.png'))

    js = ['/* Generated by tools/extract_pixelpoem.py — do not edit by hand. */',
          "'use strict';", 'const PP = {', '  props: {']
    for k in sorted(ptable):
        js.append(f'    {k}: [{ptable[k][0]}, {ptable[k][1]}],')
    js.append('  },')
    js.append('  chars: {')
    for k in sorted(ctable):
        js.append(f'    {k}: [{ctable[k][0]}, {ctable[k][1]}],')
    js.append('  },')
    js.append('};')
    js.append('window.PP = PP;')
    with open(os.path.join(ROOT, 'public', 'pixelpoem.js'), 'w') as f:
        f.write('\n'.join(js) + '\n')

    print(f'props.png {props.size}  {len(ptable)} entries')
    print(f'chars.png {chars.size}  {len(ctable)} entries')


if __name__ == '__main__':
    main()
