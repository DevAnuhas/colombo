"""Daniel Zhabotinsky's generic sedan."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

SCALE = 4.4 / 171.5
reset()
everything = load('7fd6e157')
parts = {o.name: o for o in everything}
rolling = [parts['wheels_solar_bottom_0'], parts['wheels_solar_tier_0']]
settle(everything, MIRROR @ facing(-1, 0) @ Matrix.Scale(SCALE, 4), rolling)

sheet = Sheet(1024, 1024)


def trim(base, orm):
    orm[..., 1] = 0.5
    return base * 0.8, orm


def lamps(base, orm):
    orm[..., 1], orm[..., 2] = 0.12, 0
    return base, orm


def black(base, orm):
    orm[..., 1] = 0.9
    return base * 0.75, orm


sheet.picture('trim', image(0), size=(512, 512), edit=trim)
sheet.picture('lamps', image(1), size=(512, 512), edit=lamps)
sheet.picture('tyre', image(2), size=(256, 256), edit=black)
sheet.picture('front', decal('car-front'), size=(256, 64), rough=0.45)
sheet.picture('rear', decal('car-rear'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('seats', '#2c2d30', 0.92)
c = sheet.cells['lamps']
CELL = {'solar_body': 'paint', 'solar_bottom': 'trim', 'solar_headlights': 'lamps', '07_-_Default': 'trim-dark', 'solar_void': 'seats', 'solar_glass_rim': 'black', 'solar_tier': 'tyre'}
sheet.flat('trim-dark', '#5a5c60', 0.2)

body, glass, wheel, steer, lens, inside = [], [], [], [], [], []
for name, o in parts.items():
    kind = o.data.materials[0].name
    if name.startswith('wheels'):
        for p in loose(o):
            c = coords(p).mean(0)
            if c[0] > 0 and c[1] > 0:
                wheel.append(sheet.dress(p, 'tyre' if kind == 'solar_tier' else 'alloy'))
            else:
                drop([p])
    elif name == 'stoplights_solar_glass_0':
        drop([o])
    elif kind == 'solar_glass':
        (glass if name.startswith('glass') else lens).append(sheet.dress(o, 'glass'))
    elif name.startswith('interior'):
        for p in loose(o):
            lo, hi = bounds([p])
            wheel_like = 0.28 < hi[0] - lo[0] < 0.36 and hi[1] - lo[1] < 0.2 and lo[0] > 0.1 and lo[1] > 0.2 and triangles(p) > 90
            (steer if wheel_like else inside).append(sheet.dress(p, 'black' if wheel_like else 'seats'))
    else:
        body.append(sheet.dress(o, CELL))
# The tail lamps light up red, the headlamps white; both share a picture.
stop, front = parts['stoplights_solar_headlights_0'], parts['headlight_left_solar_headlights_0']
for o, lamp in ((stop, TAIL), (front, HEAD)):
    c = sheet.cells['lamps']
    uv = np.empty(len(o.data.loops) * 2, np.float32)
    o.data.uv_layers[0].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2) * (sheet.w, sheet.h)
    for f in o.data.polygons:
        q = uv[f.loop_start:f.loop_start + f.loop_total]
        sheet.lamps.append((*(q.min(0) - 1), *(q.max(0) + 1), lamp))
plates = [sheet.dress(panel('plate', 0.36, 0.09, (0, 2.235, 0.36), (0, 1, 0.05)), 'front'), sheet.dress(panel('plate', 0.36, 0.09, (0, -2.235, 0.69), (0, -1, 0.05)), 'rear')]
lo, hi = bounds(wheel)
hub = (lo + hi) / 2
back = hub[1] - 106.55 * SCALE
lo, hi = bounds(steer)
finish('sedan', sheet, body + plates, glass, wheel,
       hubs=[(s * hub[0], y, hub[2], y > 0) for y in (hub[1], back) for s in (1, -1)],
       steer=steer, pivot=((lo + hi) / 2, (0, -0.9, 0.42)),
       seats={'driver': ((0.38, -0.05, 0.47), (0, 0, 0)), 'passenger': ((-0.38, -0.05, 0.47), (0, 0, 0))},
       budget=(12000, 1300, 400), far=2600, tinted='dark-glass', lens=lens, inside=inside)
