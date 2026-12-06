import sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi
src, out = sys.argv[1], sys.argv[2]
im = np.array(Image.open(src).convert('RGB')).astype(int)
H, W, _ = im.shape
r, g, b = im[..., 0], im[..., 1], im[..., 2]
# tačan model karirane pozadine (kvadrat ~11.73px, faza izmerena)
P, OX, OY, DARK = 1408 / 120, 0.5, 2.75, 1
X = np.arange(W) + OX; Y = np.arange(H) + OY
ix = np.floor(X / P).astype(int); iy = np.floor(Y / P).astype(int)
par = (iy[:, None] + ix[None, :]) % 2
expected = np.where(par == DARK, 13, 100)
dx = np.minimum(X % P, P - X % P); dy = np.minimum(Y % P, P - Y % P)
near_edge = (dx[None, :] < 1.6) | (dy[:, None] < 1.6)
v = im.mean(-1)
neutral = (abs(r - g) <= 3) & (abs(g - b) <= 3) & (abs(r - b) <= 3)
cand = neutral & ((abs(v - expected) <= 12) | (near_edge & (v >= 8) & (v <= 112)))
# zasenčeni kvadratići (senka mašine): savršeno sivi, tamniji od očekivanog
strict = (abs(r - g) <= 1) & (abs(g - b) <= 1) & (abs(r - b) <= 1)
cand |= strict & (v <= expected + 10)
# crveni sjaj iz "JAMMED" frejma preko pozadine: g≈b, r veći
redglow = (abs(g - b) <= 3) & (r > g + 8) & (g <= expected + 12) & (abs(g - expected) <= 25)
cand |= redglow
cand |= (abs(g - b) <= 4) & (r >= g) & near_edge & (g <= 112) & (r - g <= 140)
lab, n = ndi.label(cand)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
bg = ndi.binary_closing(bg, iterations=1) | bg
fg = ~bg
fg = ndi.binary_opening(fg, iterations=3)
# po ćeliji (3 reda x 4 kolone) zadrži najveću celinu
rows, cols = 3, 4
ch, cw = H / rows, W / cols
frames = []
for R in range(rows):
    for C in range(cols):
        y0, y1, x0, x1 = int(R * ch), int((R + 1) * ch), int(C * cw), int((C + 1) * cw)
        cell = fg[y0:y1, x0:x1]
        l, k = ndi.label(cell)
        if not k: frames.append(None); continue
        sizes = ndi.sum(cell, l, range(1, k + 1))
        m = l == (np.argmax(sizes) + 1)
        m = ndi.binary_fill_holes(m)
        alpha = ndi.gaussian_filter(m.astype(float), 0.7)
        alpha = np.clip((alpha - 0.2) / 0.6, 0, 1) * 255
        rgba = np.dstack([im[y0:y1, x0:x1], alpha]).astype(np.uint8)
        ys, xs = np.where(m)
        frames.append(rgba[ys.min():ys.max() + 1, xs.min():xs.max() + 1])
FW = max(f.shape[1] for f in frames) + 8; FH = max(f.shape[0] for f in frames) + 8
print('frame', FW, FH)
sheet = Image.new('RGBA', (FW * cols, FH * rows), (0, 0, 0, 0))
for i, f in enumerate(frames):
    R, C = divmod(i, cols)
    img = Image.fromarray(f, 'RGBA')
    sheet.alpha_composite(img, (C * FW + (FW - img.width) // 2, R * FH + FH - 4 - img.height))
sheet.save(out, optimize=True)
