import sys, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
src, out_png, out_json = sys.argv[1:4]
# pozadina: broj (npr. 133 siva, 0 crna) ili "checker:LO:HI" za karirani raspon sivih
BGARG = sys.argv[4] if len(sys.argv) > 4 else '133'
TOL = int(sys.argv[5]) if len(sys.argv) > 5 else 22
CHECKER = BGARG.startswith('checker')
if CHECKER: _, LO, HI = BGARG.split(':'); LO, HI = int(LO), int(HI); BG = (LO + HI) // 2
else: BG = int(BGARG)
im = np.array(Image.open(src).convert('RGB')).astype(int)
H, W, _ = im.shape
r,g,b = im[...,0], im[...,1], im[...,2]
# pozadina: siva, niska saturacija, blizu 133
if CHECKER:
    v = im.mean(-1)
    gray = (abs(r-g)<=5)&(abs(g-b)<=5)&(abs(r-b)<=5)&(v>=LO)&(v<=HI)
else:
    gray = (abs(r-g)<10)&(abs(g-b)<10)&(abs(r-BG)<TOL)
lab, n = ndi.label(gray)
border = set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]]))) - {0}
bg = np.isin(lab, list(border))
alpha = np.where(bg, 0, 255).astype(np.uint8)
# meka ivica: piksel uz pozadinu dobija delimičnu providnost
edge = ndi.binary_dilation(bg) & ~bg
dist = np.sqrt(((im-BG)**2).sum(-1))
alpha[edge] = 255 if CHECKER else np.clip(dist[edge]*3, 0, 255).astype(np.uint8)
fg = alpha > 0
fg = ndi.binary_opening(fg, iterations=1)
lab2, n2 = ndi.label(fg)
sizes = ndi.sum(fg, lab2, range(1, n2+1))
objs = ndi.find_objects(lab2)
boxes = [ (s, i+1) for i,s in enumerate(objs) if sizes[i] > 3000 ]
print('frames found:', len(boxes))
# grupiši u redove po y centru
boxes.sort(key=lambda b: (b[0][0].start+b[0][0].stop)/2)
rows=[]
for bx in boxes:
    cy=(bx[0][0].start+bx[0][0].stop)/2
    if rows and abs(rows[-1][0]-cy)<80: rows[-1][1].append(bx)
    else: rows.append([cy,[bx]])
rows=[sorted(r[1], key=lambda b:b[0][1].start) for r in rows]
print([len(r) for r in rows])
rgba = np.dstack([im.astype(np.uint8), alpha])
F = 256
frames=[]
for r in rows:
    for (sl, lid) in r:
        ys, xs = sl
        crop = rgba[ys, xs].copy()
        crop[...,3] = np.where(ndi.binary_dilation(lab2[ys,xs]==lid, iterations=2), crop[...,3], 0)
        h, w = crop.shape[:2]
        # x poravnanje: centar glave (gornjih 40%)
        head = crop[:int(h*0.4),:,3] > 0
        cols = np.where(head.any(0))[0]
        hx = (cols[0]+cols[-1])/2
        frames.append((crop, hx))
maxh = max(f[0].shape[0] for f in frames); scale = (F-8)/maxh
sheet = Image.new('RGBA', (F*4, F*len(rows)), (0,0,0,0))
for i,(crop,hx) in enumerate(frames):
    img = Image.fromarray(crop, 'RGBA')
    nw, nh = round(img.width*scale), round(img.height*scale)
    img = img.resize((nw, nh), Image.LANCZOS)
    col, row = i%4, i//4
    x = col*F + round(F/2 - hx*scale); y = row*F + F - 4 - nh   # stopala na dnu
    sheet.alpha_composite(img, (max(col*F, x), y))
sheet.save(out_png, optimize=True)
json.dump({'frame':F,'cols':4,'rows':len(rows)}, open(out_json,'w'))
