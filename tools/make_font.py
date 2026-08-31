#!/usr/bin/env python3
"""Build BLACKMARK's display face: a 5x7 bitmap font, as a real TTF.

Why build one rather than link a webfont: the game is pixel art, and a smooth
anti-aliased face over it is the single loudest thing saying "interface" rather
than "game". A pixel face fixes that — but a linked one is a network dependency
that renders differently (or not at all) depending on where the page is opened,
and I cannot see it to tune against. Built here, it ships in the repo, renders
identically everywhere, and can be looked at.

Each glyph is a 5-wide, 8-tall bitmap. Rows 0-6 sit above the baseline, row 7
hangs below it for the comma and semicolon tails. Every lit pixel becomes one
square contour, so the outline really is the bitmap — at 8, 16 or 24px it lands
on whole pixels and stays crisp.

Lowercase deliberately maps to the uppercase shapes. This is a display face for
labels, numbers and headings, all of which are set in caps anyway; body copy
stays in the sans, because a 5x7 face is unreadable at paragraph length.

Run:  python3 tools/make_font.py
"""
import os
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'public', 'assets', 'blackmark.ttf')

UPM = 1000
P = 125                     # one bitmap pixel, in font units
COLS, ROWS = 5, 8
ADV = 6 * P                 # 5 wide plus a one-pixel gap
BASELINE_ROW = 6            # rows 0..6 above the baseline, row 7 below

G = {
    'space': '...../...../...../...../...../...../...../.....',
    'A': '.###./#...#/#...#/#####/#...#/#...#/#...#/.....',
    'B': '####./#...#/#...#/####./#...#/#...#/####./.....',
    'C': '.###./#...#/#..../#..../#..../#...#/.###./.....',
    'D': '####./#...#/#...#/#...#/#...#/#...#/####./.....',
    'E': '#####/#..../#..../####./#..../#..../#####/.....',
    'F': '#####/#..../#..../####./#..../#..../#..../.....',
    'G': '.###./#...#/#..../#.###/#...#/#...#/.###./.....',
    'H': '#...#/#...#/#...#/#####/#...#/#...#/#...#/.....',
    'I': '#####/..#../..#../..#../..#../..#../#####/.....',
    'J': '....#/....#/....#/....#/#...#/#...#/.###./.....',
    'K': '#...#/#..#./#.#../##.../#.#../#..#./#...#/.....',
    'L': '#..../#..../#..../#..../#..../#..../#####/.....',
    'M': '#...#/##.##/#.#.#/#...#/#...#/#...#/#...#/.....',
    'N': '#...#/##..#/#.#.#/#..##/#...#/#...#/#...#/.....',
    'O': '.###./#...#/#...#/#...#/#...#/#...#/.###./.....',
    'P': '####./#...#/#...#/####./#..../#..../#..../.....',
    'Q': '.###./#...#/#...#/#...#/#.#.#/#..#./.##.#/.....',
    'R': '####./#...#/#...#/####./#.#../#..#./#...#/.....',
    'S': '.###./#...#/#..../.###./....#/#...#/.###./.....',
    'T': '#####/..#../..#../..#../..#../..#../..#../.....',
    'U': '#...#/#...#/#...#/#...#/#...#/#...#/.###./.....',
    'V': '#...#/#...#/#...#/#...#/#...#/.#.#./..#../.....',
    'W': '#...#/#...#/#...#/#...#/#.#.#/##.##/#...#/.....',
    'X': '#...#/#...#/.#.#./..#../.#.#./#...#/#...#/.....',
    'Y': '#...#/#...#/.#.#./..#../..#../..#../..#../.....',
    'Z': '#####/....#/...#./..#../.#.../#..../#####/.....',
    'zero': '.###./#...#/#..##/#.#.#/##..#/#...#/.###./.....',
    'one': '..#../.##../..#../..#../..#../..#../#####/.....',
    'two': '.###./#...#/....#/..##./.#.../#..../#####/.....',
    'three': '####./....#/....#/.###./....#/....#/####./.....',
    'four': '#..#./#..#./#..#./#####/...#./...#./...#./.....',
    'five': '#####/#..../####./....#/....#/#...#/.###./.....',
    'six': '.###./#..../#..../####./#...#/#...#/.###./.....',
    'seven': '#####/....#/...#./..#../.#.../.#.../.#.../.....',
    'eight': '.###./#...#/#...#/.###./#...#/#...#/.###./.....',
    'nine': '.###./#...#/#...#/.####/....#/....#/.###./.....',
    'period': '...../...../...../...../...../...../..#../.....',
    'comma': '...../...../...../...../...../..#../..#../.#...',
    'colon': '...../...../..#../...../...../..#../...../.....',
    'semicolon': '...../...../..#../...../...../..#../..#../.#...',
    'exclam': '..#../..#../..#../..#../..#../...../..#../.....',
    'question': '.###./#...#/....#/..##./..#../...../..#../.....',
    'quotesingle': '..#../..#../...../...../...../...../...../.....',
    'quotedbl': '.#.#./.#.#./...../...../...../...../...../.....',
    'hyphen': '...../...../...../.###./...../...../...../.....',
    'plus': '...../...../..#../.###./..#../...../...../.....',
    'slash': '....#/....#/...#./..#../.#.../#..../#..../.....',
    'backslash': '#..../#..../.#.../..#../...#./....#/....#/.....',
    'parenleft': '...#./..#../.#.../.#.../.#.../..#../...#./.....',
    'parenright': '.#.../..#../...#./...#./...#./..#../.#.../.....',
    'bracketleft': '.###./.#.../.#.../.#.../.#.../.#.../.###./.....',
    'bracketright': '.###./...#./...#./...#./...#./...#./.###./.....',
    'percent': '#...#/#..#./...#./..#../.#.../.#..#/#...#/.....',
    'underscore': '...../...../...../...../...../...../...../#####',
    'numbersign': '.#.#./#####/.#.#./#####/.#.#./...../...../.....',
    'at': '.###./#...#/#.###/#.#.#/#.###/#..../.###./.....',
    'asterisk': '...../#.#.#/.###./#####/.###./#.#.#/...../.....',
    'equal': '...../...../#####/...../#####/...../...../.....',
    'less': '...#./..#../.#.../#..../.#.../..#../...#./.....',
    'greater': '.#.../..#../...#./....#/...#./..#../.#.../.....',
    'bar': '..#../..#../..#../..#../..#../..#../..#../.....',
    'periodcentered': '...../...../...../..#../...../...../...../.....',
    'multiply': '...../#...#/.#.#./..#../.#.#./#...#/...../.....',
    'ellipsis': '...../...../...../...../...../...../#.#.#/.....',
    'bullet': '...../...../.###./.###./.###./...../...../.....',
    'arrowright': '...../..#../...#./#####/...#./..#../...../.....',
    'triangleright': '#..../##.../###../####./###../##.../#..../.....',
}

# unicode -> glyph name
CMAP = {
    0x20: 'space', 0x21: 'exclam', 0x22: 'quotedbl', 0x23: 'numbersign',
    0x25: 'percent', 0x27: 'quotesingle', 0x28: 'parenleft', 0x29: 'parenright',
    0x2A: 'asterisk', 0x2B: 'plus', 0x2C: 'comma', 0x2D: 'hyphen',
    0x2E: 'period', 0x2F: 'slash',
    0x3A: 'colon', 0x3B: 'semicolon', 0x3C: 'less', 0x3D: 'equal', 0x3E: 'greater',
    0x3F: 'question', 0x40: 'at',
    0x5B: 'bracketleft', 0x5C: 'backslash', 0x5D: 'bracketright', 0x5F: 'underscore',
    0x7C: 'bar',
    0x00B7: 'periodcentered', 0x00D7: 'multiply', 0x2026: 'ellipsis',
    0x2022: 'bullet', 0x2192: 'arrowright', 0x25B8: 'triangleright',
    0x2013: 'hyphen', 0x2014: 'hyphen',       # en/em dash borrow the hyphen
}
DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
for i, name in enumerate(DIGITS):
    CMAP[0x30 + i] = name
for i in range(26):
    up = chr(ord('A') + i)
    CMAP[ord(up)] = up
    CMAP[ord('a') + i] = up          # lowercase borrows the capital: small caps


def draw(pen, bitmap):
    """One filled square per lit pixel. Squares that touch simply overlap —
    a non-zero fill makes that a single solid shape, which is what a bitmap
    glyph is."""
    rows = bitmap.split('/')
    assert len(rows) == ROWS, (len(rows), bitmap)
    for r, row in enumerate(rows):
        assert len(row) == COLS, (row, bitmap)
        for c, ch in enumerate(row):
            if ch != '#':
                continue
            x0, y0 = c * P, (BASELINE_ROW - r) * P
            pen.moveTo((x0, y0))
            pen.lineTo((x0 + P, y0))
            pen.lineTo((x0 + P, y0 + P))
            pen.lineTo((x0, y0 + P))
            pen.closePath()


def main():
    names = ['.notdef'] + sorted(G.keys())
    fb = FontBuilder(UPM, isTTF=True)
    fb.setupGlyphOrder(names)
    fb.setupCharacterMap({cp: n for cp, n in CMAP.items() if n in G})

    glyphs, metrics = {}, {}
    for name in names:
        pen = TTGlyphPen(None)
        if name != '.notdef':
            draw(pen, G[name])
        glyphs[name] = pen.glyph()
        metrics[name] = (ADV, 0)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    fb.setupHorizontalHeader(ascent=int(7.2 * P), descent=-int(1.2 * P))
    fb.setupNameTable({
        'familyName': 'Blackmark Pixel', 'styleName': 'Regular',
        'psName': 'BlackmarkPixel-Regular',
        'fullName': 'Blackmark Pixel', 'version': '1.0',
    })
    fb.setupOS2(sTypoAscender=int(7.2 * P), sTypoDescender=-int(1.2 * P),
                usWinAscent=int(7.2 * P), usWinDescent=int(1.2 * P))
    fb.setupPost()
    fb.save(OUT)
    print('wrote', OUT, os.path.getsize(OUT), 'bytes,', len(names), 'glyphs')


if __name__ == '__main__':
    main()
