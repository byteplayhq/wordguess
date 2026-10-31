#!/usr/bin/env python3
"""Generate the Splat FX feature icon by hollowing out the real slime asset.

    python make-splat-icon.py

Writes assets/splat-icon.webp, which index.html's Splat FX card points at.

Why an image and not an SVG like the other five feature icons: the splat has a
dozen arms about a tenth of its width, so any outline of it at icon size has
the two sides of each arm land on top of each other. Hand-drawn versions came
out as a cartoon sun; tracing and simplifying it lost the shape. Hollowing the
asset itself keeps the real silhouette and accepts that the arms and droplets
read as solid, which at 32 px is barely visible.

The method is an erosion: shrink the alpha channel, subtract the shrunken copy
from the original, and keep the band that is left. That band is the real
splat's edge, pixel for pixel, with no tracing or redrawing.

Re-run this if slime.webp is ever replaced.
"""
import os
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "demo", "assets", "slime.webp")
OUT = os.path.join(HERE, "assets", "splat-icon.webp")

DISPLAY = 32        # px the icon is drawn at in the card
SCALE = 3           # export at 3x, so it stays crisp on a dense screen
RING_CSS = 1.4      # ring width in CSS px. The neighbouring icons' stroke is
                    # 1.83; going thinner here keeps more of the inside open.
COLOR = (52, 211, 153)   # --green, the same value the sibling icons stroke with

# Erode at high resolution and downsample afterwards: eroding at the output
# size would quantise the ring to whole pixels and leave it ragged.
WORK = DISPLAY * 8

alpha = Image.open(SRC).convert("RGBA").split()[3].resize((WORK, WORK), Image.LANCZOS)

inner = alpha
# Iterated 3x3 rather than one large kernel: PIL's MinFilter is square, and a
# single big square erodes the diagonals less than the axes, which squares the
# shape off. Repeating a 3x3 approximates a round structuring element.
for _ in range(int(round(RING_CSS * WORK / DISPLAY))):
    inner = inner.filter(ImageFilter.MinFilter(3))

band = np.clip(np.array(alpha, np.int16) - np.array(inner, np.int16), 0, 255).astype(np.uint8)

rgba = np.zeros((WORK, WORK, 4), np.uint8)
rgba[:, :, 0], rgba[:, :, 1], rgba[:, :, 2] = COLOR
rgba[:, :, 3] = band

size = DISPLAY * SCALE
img = Image.fromarray(rgba).resize((size, size), Image.LANCZOS)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
img.save(OUT, "WEBP", lossless=True, quality=100)
print("wrote %s  (%dx%d, %.1f KB)" % (OUT, size, size, os.path.getsize(OUT) / 1024.0))
