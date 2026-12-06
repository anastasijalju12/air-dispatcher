import numpy as np
from PIL import Image
from scipy import ndimage as ndi
im = np.array(Image.open('masc/sheet.jpg').convert('RGB')).astype(float)
H, W, _ = im.shape
mx, mn = im.max(-1), im.min(-1)
sat = (mx - mn) / np.maximum(mx, 1)
v = im.mean(-1)
# pozadina: svetlo i neobojeno, povezano sa ivicom (JPEG šum -> tolerancija)
light = (v > 200) & (sat < 0.12)
lab, n = ndi.label(light)
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(border))
fg = ~bg
fg = ndi.binary_opening(fg, iterations=1)
l2, n2 = ndi.label(fg)
idx = range(1, n2 + 1)
sizes = ndi.sum(fg, l2, idx); msat = ndi.mean(sat, l2, idx); cms = ndi.center_of_mass(fg, l2, idx)
F = 192
cw, ch = W / 3, H / 3
cells = {(r, c): np.zeros((H, W), bool) for r in range(3) for c in range(3)}
for i, (sz, s, (cy, cx)) in enumerate(zip(sizes, msat, cms)):
    if sz < 12 or s < 0.22: continue          # sitnice i sive ikonice aplikacije
    r, c = min(2, int(cy // ch)), min(2, int(cx // cw))
    cells[(r, c)] |= (l2 == i + 1)
sheet = Image.new('RGBA', (F * 3, F * 3), (0, 0, 0, 0))
for (r, c), m in cells.items():
    m = ndi.binary_fill_holes(m)
    ys, xs = np.where(m)
    a = np.clip((ndi.gaussian_filter(m.astype(float), 0.6) - 0.15) / 0.7, 0, 1) * 255
    rgba = np.dstack([im, a]).astype(np.uint8)[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    fr = Image.fromarray(rgba, 'RGBA')
    k = min(1.25, (F - 8) / fr.height, (F - 8) / fr.width)
    fr = fr.resize((round(fr.width * k), round(fr.height * k)), Image.LANCZOS)
    sheet.alpha_composite(fr, (c * F + (F - fr.width) // 2, r * F + F - 4 - fr.height))
sheet.save('masc/mascot-dance.png')
sheet.save('masc/mascot-dance.webp', 'WEBP', quality=88, method=6)
bgc = Image.new('RGBA', sheet.size, (25, 32, 50, 255)); bgc.alpha_composite(sheet); bgc.save('/tmp/mascot.png')
print('ok', sheet.size)
