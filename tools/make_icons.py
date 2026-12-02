#!/usr/bin/env python3
"""Erzeugt die App-Icons (PNG) mit Pillow: Verlauf, drei Balken (Wahrscheinlichkeit) und eine Leiste darunter."""
from PIL import Image, ImageDraw
import os
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'icons'); os.makedirs(OUT, exist_ok=True)
def master(scale=1.0, size=1024):
    S = size
    img = Image.new('RGB', (S, S)); px = img.load()
    c1, c2 = (91, 108, 255), (108, 72, 232)
    for y in range(S):
        for x in range(S):
            t = (x * 0.45 + y * 0.55) / S
            px[x, y] = tuple(int(c1[i] + (c2[i] - c1[i]) * t) for i in range(3))
    k = 4; big = Image.new('RGBA', (S * k, S * k), (0, 0, 0, 0)); d = ImageDraw.Draw(big)
    def rr(x0, y0, x1, y1, r, fill):
        d.rounded_rectangle([x0 * k, y0 * k, x1 * k, y1 * k], radius=r * k, fill=fill)
    cx = S / 2; u = S * scale / 1024
    def P(v): return cx + (v - 512) * u
    def Y(v): return S / 2 + (v - 512) * u
    # drei Balken
    w = 128 * u
    rr(P(262), Y(520), P(262) + w, Y(740), 40 * u, (255, 255, 255, 235))
    rr(P(448), Y(380), P(448) + w, Y(740), 40 * u, (255, 255, 255, 255))
    rr(P(634), Y(270), P(634) + w, Y(740), 40 * u, (18, 214, 196, 255))
    # Wahrscheinlichkeitsleiste
    rr(P(262), Y(792), P(762), Y(832), 20 * u, (255, 255, 255, 90))
    rr(P(262), Y(792), P(532), Y(832), 20 * u, (255, 255, 255, 255))
    over = big.resize((S, S), Image.LANCZOS); img.paste(over, (0, 0), over); return img
m = master(1.0); m.save(os.path.join(OUT, 'master-1024.png'))
for name, sz in (('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180), ('favicon-32.png', 32)):
    m.resize((sz, sz), Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)
master(0.62).resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, 'icon-maskable-512.png'), optimize=True)
os.remove(os.path.join(OUT, 'master-1024.png'))
print('Icons:', sorted(os.listdir(OUT)))
