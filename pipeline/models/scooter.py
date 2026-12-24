"""idth006's scooter without the flames and the maker's name."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

SCALE = 1.77 / 17.98
reset()
everything = load('7f658ba5')
parts = {o.name.removeprefix('defaultMaterial').lstrip('.') or '000': o for o in everything}
settle(everything, facing(0, -1) @ Matrix.Scale(SCALE, 4), [parts['010'], parts['025']])

sheet = Sheet(1536, 1024)


def shell(base, orm):
    red = redness(base)
    yellow = (np.minimum(base[..., 0], base[..., 1]) - base[..., 2] > 0.18).astype(np.float32) # flames, and brass rails
    paint = grow(grow((red > 0.4).astype(np.float32), 9), -8)
    paint = np.maximum(paint, red)
    grey = base.mean(2, keepdims=True)
    rail = np.clip(yellow - paint, 0, 1)[..., None]
    base = base * (1 - rail) + 0.72 * rail
    base = base * (1 - paint[..., None]) + 0.97 * paint[..., None]
    orm[..., 0] = paint
    orm[..., 1] = np.where(paint > 0.5, 0.22, np.clip(orm[..., 1], 0.25, 0.8))
    orm[..., 2] = np.where(paint > 0.5, 0, orm[..., 2])
    return base, orm


def rubber(base, orm):
    orm[..., 1] = np.clip(orm[..., 1], 0.6, 0.95)
    orm[..., 2] = 0
    return np.repeat(base.mean(2, keepdims=True), 3, 2), orm


sheet.picture('metal', image(0), image(1), image(2), (1024, 1024), edit=shell)
sheet.picture('rubber-pic', image(3), image(4), image(5), (512, 512), edit=rubber)
sheet.picture('front', decal('tuktuk-front'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('dial', '#1a1d22', 0.12)
CELL = {'Metal': 'metal', 'Gummi': 'rubber-pic', 'Light_glass': 'mirror'}
tyre = [parts.pop('025'), parts.pop('024')]
drop([parts.pop('010')])
bars = [parts.pop(k) for k in ('007', '008', '009', '011', '012', '013', '016', '017', '019', '020', '021', '022')]
body = list(parts.values())
tail = parts['002']
for o in body + bars + tyre:
    kind = o.data.materials[0].name
    if kind == 'Light_glass':
        def cell(f, o=o):
            if o is tail:
                return 'tail'
            if o.name.endswith('.012'): # headlamp in front, clocks behind
                return 'bulb' if f.normal.y > 0.2 else 'dial'
            return 'mirror' if o.name.endswith('.017') else 'paint'
        sheet.dress(o, cell)
    else:
        sheet.dress(o, CELL)
hub = (bounds(tyre[:1])[0] + bounds(tyre[:1])[1]) / 2
plate = sheet.dress(panel('plate', 0.17, 0.045, (0, -0.912, 0.455), (0, -1, 0.15)), 'front')
finish('scooter', sheet, body + [plate], [], tyre,
       hubs=[(0, hub[1] + 13.62 * SCALE, hub[2], True), (0, hub[1], hub[2], False)],
       steer=bars, pivot=((0, 0.36, 0.7), (0, -0.4, 1)),
       seats={'driver': ((0, -0.24, 0.76), (0, 0, 0)), 'passenger': ((0, -0.55, 0.8), (0, 0, 0))},
       budget=(9000, 900, 4200), far=1800, reach=0.4)
