"""Horizontalno raširi svaki frejm sheet-a (kad je lik u jednom setu uži nego u drugom).
   python3 widen.py ulaz.png izlaz.png 1.18"""
import sys, numpy as np
from PIL import Image
src, out, k = sys.argv[1], sys.argv[2], float(sys.argv[3])
F = 256
im = Image.open(src).convert('RGBA')
res = Image.new('RGBA', im.size, (0, 0, 0, 0))
for r in range(im.height // F):
    for c in range(im.width // F):
        fr = im.crop((c * F, r * F, c * F + F, r * F + F))
        a = np.array(fr)[..., 3] > 128
        if not a.any(): continue
        # centar glave (gornjih 40%) ostaje na istom mestu, kao u ostatku sheet-a
        ys = np.where(a.any(1))[0]; top = a[: ys[0] + int((ys[-1] - ys[0]) * 0.4)]
        xs = np.where(top.any(0))[0]; hx = (xs[0] + xs[-1]) / 2
        w = round(F * k)
        big = fr.resize((w, F), Image.LANCZOS)
        ox = round(hx - hx * k)
        frame = Image.new('RGBA', (F, F), (0, 0, 0, 0))
        frame.alpha_composite(big.crop((max(0, -ox), 0, max(0, -ox) + F, F)), (max(0, ox), 0))
        res.alpha_composite(frame, (c * F, r * F))
res.save(out, optimize=True)
