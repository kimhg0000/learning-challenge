"""Builds public/characters/{type}/album-stage-{1..5}.webp for the printable
15-week album (src/ui/album.ts): the same art as stage-{n}.webp, with the
white background made transparent.

Why: the album first blended the white-background images onto its cream
paper with CSS mix-blend-mode + mask-image. That looked right on screen,
but some browsers' "Save as PDF" output dropped those images entirely, so
the album now uses plain transparent images instead.

Only background white that touches the image border is removed (flood fill),
so white fur, eyes and highlights inside a character are kept.

Run from the repo root:  python3 scripts/make-album-character-assets.py
"""
from collections import deque
from PIL import Image

TYPES = ('rabbit', 'fox', 'otter', 'panda')
BG_MIN = 236   # a pixel is background-ish if all of r,g,b >= this
SOFT_MIN = 200  # edge pixels lighter than this get partial alpha (anti-aliasing)


def knock_out_white(im: Image.Image) -> Image.Image:
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()
    lo = lambda p: min(p[0], p[1], p[2])
    seen = bytearray(w * h)
    bg = bytearray(w * h)
    q = deque([(x, y) for x in range(w) for y in (0, h - 1)] + [(x, y) for y in range(h) for x in (0, w - 1)])
    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        if lo(px[x, y]) < BG_MIN:
            continue
        bg[i] = 1
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                q.append((nx, ny))
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            if bg[y * w + x]:
                px[x, y] = (r, g, b, 0)
                continue
            near_bg = any(
                0 <= x + dx < w and 0 <= y + dy < h and bg[(y + dy) * w + x + dx]
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
            )
            m = lo((r, g, b))
            if near_bg and m >= SOFT_MIN:
                px[x, y] = (r, g, b, int(255 * (255 - m) / (255 - SOFT_MIN)))
    return im


if __name__ == '__main__':
    for t in TYPES:
        for s in range(1, 6):
            src = f'public/characters/{t}/stage-{s}.webp'
            out = f'public/characters/{t}/album-stage-{s}.webp'
            knock_out_white(Image.open(src)).save(out, 'WEBP', quality=90, method=6)
            print(out)
