"""Zamena glave: glava iz frejma za hodanje (profil udesno) ide na sve frejmove za rad.
Glava je elipsa: širina = najširi red u gornjem delu, visina = od vrha do vrata
(vrat = red gde se leva kontura lika najviše uvuče između glave i tela)."""
import sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi
work = Image.open(sys.argv[1]).convert('RGBA')
walk = Image.open(sys.argv[2]).convert('RGBA')
out = sys.argv[3]
src_col = int(sys.argv[4]) if len(sys.argv) > 4 else 0
F = 256

def head_ellipse(fr):
    a = np.array(fr)[..., 3] > 128
    y0 = np.where(a.any(1))[0][0]
    best = (0, 0, 0)
    for y in range(y0 + 15, y0 + 80):
        xs = np.where(a[y])[0]
        if len(xs) and xs[-1] - xs[0] > best[0]: best = (xs[-1] - xs[0], xs[0], xs[-1])
    w, x0, x1 = best
    left = np.array([np.where(a[y])[0][0] if a[y].any() else 0 for y in range(F)])
    neck = y0 + 100 + int(np.argmax(left[y0 + 100:y0 + 160]))
    rx, ry = w / 2, (neck - y0) / 2
    return (x0 + x1) / 2, y0 + ry, rx, ry, neck

src = walk.crop((src_col * F, 2 * F, src_col * F + F, 3 * F))
scx, scy, srx, sry, sneck = head_ellipse(src)
sa = np.array(src).astype(float)
yy, xx = np.mgrid[0:F, 0:F]
e = np.sqrt(((xx - scx) / srx) ** 2 + ((yy - scy) / sry) ** 2)
inside = (e <= 1.08) & (yy <= sneck + 1)
inside |= (xx > scx + srx * 0.45) & (yy > scy - sry * 0.1) & (yy <= sneck) & (e <= 1.3)   # usta u profilu
soft = ndi.gaussian_filter(inside.astype(float), 0.8)
sa[..., 3] = np.minimum(sa[..., 3], soft * 255)
bx0, by0 = int(scx - srx * 1.35), int(scy - sry * 1.35)
head = Image.fromarray(sa.astype(np.uint8), 'RGBA').crop((bx0, by0, int(scx + srx * 1.35), sneck + 3))

res = work.copy()
for r in range(work.height // F):
    for c in range(work.width // F):
        fr = work.crop((c * F, r * F, c * F + F, r * F + F))
        if not np.array(fr)[..., 3].any(): continue
        cx, cy, rx, ry, neck = head_ellipse(fr)
        kx, ky = rx * 1.04 / srx, ry * 1.04 / sry          # malo veća da prekrije staru
        h = head.resize((round(head.width * kx), round(head.height * ky)), Image.LANCZOS)
        ox = round(cx - (scx - bx0) * kx)
        oy = round(neck + 2 - (sneck + 3 - by0) * ky)      # dno glave = vrat
        res.alpha_composite(h, (c * F + ox, r * F + oy))
res.save(out, optimize=True)
print('src head', round(srx), round(sry), 'neck', sneck)
