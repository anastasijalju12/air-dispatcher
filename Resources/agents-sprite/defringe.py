"""Skida svetle/sive ivične piksele (ostatak pozadine) oko konture."""
import sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi
im = np.array(Image.open(sys.argv[1]).convert('RGBA')).astype(int)
lo = int(sys.argv[3]) if len(sys.argv) > 3 else 110
rgb, a = im[..., :3], im[..., 3]
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
grayish = (abs(r - g) < 18) & (abs(g - b) < 18) & (rgb.mean(-1) > lo)
for _ in range(3):
    edge = (a > 0) & ndi.binary_dilation(a == 0)
    kill = edge & grayish
    if not kill.any(): break
    a[kill] = 0
im[..., 3] = a
Image.fromarray(im.astype(np.uint8), 'RGBA').save(sys.argv[2], optimize=True)
