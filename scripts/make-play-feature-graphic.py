"""Builds the Google Play feature graphic (1024 x 500) for Kaona Files.

Minimal layout in the app icon's palette: olive background that deepens away from a white orb,
the name and one line of features.

Usage: python scripts/make-play-feature-graphic.py [output.png]
Default output: release/play/kaona-files-feature-graphic.png
"""
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'release', 'play', 'kaona-files-feature-graphic.png')

S = 2  # draw at 2x, downscale at the end for smooth edges
W, H = 1024 * S, 500 * S

# Colours sampled from build/kaona-orb-master-512.png
OLIVE = np.array((152, 144, 63), np.float32)       # icon background
OLIVE_DEEP = np.array((74, 70, 29), np.float32)    # same hue, darker, for the edges
WHITE = np.array((255, 255, 252), np.float32)

INTER = os.path.join(ROOT, 'public', 'inter-latin.woff2')  # the app's own variable Inter


def inter(size, weight):
    f = ImageFont.truetype(INTER, size)
    f.set_variation_by_axes([weight])
    return f


# Wordmark like the Kaona Player header: "Kaona" heavy, the product name light
kaona_font = inter(54 * S, 800)
files_font = inter(54 * S, 300)
line_font = inter(15 * S, 400)
FEATURES = 'READ  ·  EDIT  ·  SIGN  ·  COMPRESS'
TRACKING = 1.6 * S

probe = ImageDraw.Draw(Image.new('RGB', (1, 1)))
kaona_w = probe.textlength('Kaona', font=kaona_font)
space_w = probe.textlength(' ', font=files_font) * 0.9
files_w = probe.textlength('Files', font=files_font)
title_w = kaona_w + space_w + files_w
line_w = sum(probe.textlength(ch, font=line_font) + TRACKING for ch in FEATURES) - TRACKING
text_w = max(title_w, line_w) / S

# Layout (1x pixels): orb on the left, text a little left of the right half, so the visible group
# (orb halo + text) sits around the centre of the banner
OX, OY = 262, 250
TEXT_X = 482 * S

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
r = np.sqrt((xx / S - OX) ** 2 + (yy / S - OY) ** 2)

# Background: icon olive around the orb, deepening smoothly towards the edges
t = np.clip(r / 760, 0, 1) ** 1.25
px = OLIVE + (OLIVE_DEEP - OLIVE) * t[..., None]

# White orb, same falloff as the icon: solid core, soft halo into the olive
orb = np.clip(1 - (r - 30) / 165, 0, 1) ** 1.9
px = px + (WHITE - px) * orb[..., None]

img = Image.fromarray(np.clip(px, 0, 255).astype(np.uint8), 'RGB')
d = ImageDraw.Draw(img)

# Title block, vertically centred on the orb
tb = d.textbbox((0, 0), 'Kaona', font=kaona_font)
title_h = tb[3] - tb[1]
line_gap = 26 * S
block_h = title_h + line_gap + 15 * S
top = H // 2 - block_h // 2
ink = (250, 249, 242)
d.text((TEXT_X, top - tb[1]), 'Kaona', font=kaona_font, fill=ink)
d.text((TEXT_X + kaona_w + space_w, top - tb[1]), 'Files', font=files_font, fill=ink)

cx = TEXT_X + 3 * S
for ch in FEATURES:
    d.text((cx, top + title_h + line_gap), ch, font=line_font, fill=(236, 233, 214))
    cx += d.textlength(ch, font=line_font) + TRACKING

img = img.resize((1024, 500), Image.LANCZOS)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
img.save(OUT, 'PNG', optimize=True)
print(OUT, img.size, os.path.getsize(OUT) // 1024, 'Ko', 'text ends at', round(TEXT_X / S + text_w))
