"""The small hatchback half of Colombo drives: Daniel Zhabotinsky's, with the steering wheel moved to the right."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

reset()
everything = load('055ff8a2')
parts = {o.name: o for o in everything}
wheels = [o for o in everything if o.name.startswith('wheel')]
settle(everything, MIRROR @ facing(-1, 0) @ Matrix.Scale(3.84 / 151.1, 4), wheels)

sheet = Sheet(1536, 1024)


def shell(base, orm):
    h, w = base.shape[:2]
    grey = base.mean(2, keepdims=True)
    paint = np.clip((grey - 0.5) / 0.15, 0, 1)
    paint[int(0.76 * h):, int(0.74 * w):] = 0 # the wheel
    orm[..., 0] = paint[..., 0]
    orm[..., 1] = np.where(paint[..., 0] > 0.5, 0.24, orm[..., 1])
    orm[..., 2] = np.where(paint[..., 0] > 0.5, 0, orm[..., 2])
    return base * (1 - paint) + np.clip(grey / 0.84, 0, 1) * paint, orm


def seats(base, orm):
    orm[..., 1] = np.clip(orm[..., 1], 0.55, 1)
    orm[..., 2] = 0
    return np.clip(base * 1.5 + 0.02, 0, 1), orm


sheet.picture('body', image(0), image(1), image(2), (1024, 1024), edit=shell)
sheet.picture('inside', image(3), image(4), None, (512, 512), edit=seats)
sheet.picture('front', decal('car-front'), size=(256, 64), rough=0.45)
sheet.picture('rear', decal('car-rear'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('projector', '#9aa1a8', 0.08, 0.7, lamp=HEAD)
sheet.lamp('body', 0.02, 0.115, 0.15, 0.275, TAIL)

CELL = {'MODERNHATCH_body': 'body', 'MODERNHATCH_INTERIOR': 'inside', 'GLASS': 'glass'}
body, glass, wheel, steer, inside = [], [], [], [], []
for name, o in parts.items():
    kind = o.data.materials[0].name
    if kind == 'MODERNHATCH_INTERIOR' and name.startswith('body'):
        for p in loose(o):
            lo, hi = bounds([p])
            (steer if 380 < triangles(p) < 410 and hi[0] - lo[0] < 0.4 else inside).append(p)
    elif kind == 'GLASS':
        glass.append(o)
    elif not name.startswith('wheel'):
        body.append(o)
    elif bounds([o])[0][0] > 0 and bounds([o])[0][1] > 0:
        wheel.append(o)
for o in body + wheel + steer + inside:
    sheet.dress(o, CELL)
for o in glass:
    sheet.dress(o, 'glass')
lens = [parts['headlights_GLASS_0']]
glass.remove(lens[0])
bulbs = []
for x, z, r in ((0.548, 0.7, 0.05), (0.418, 0.63, 0.034)): # projectors at the bottom of the dark pockets
    spot = drape('spot', body, 0.02, 0.02, (x, z), 6, 0)
    y = bounds([spot])[1][1] + 0.004
    drop([spot])
    for s in (-1, 1):
        bulbs.append(sheet.dress(disc('bulb', r, 0.03, (s * x, y, z), 'Y', 20, 0.012), 'projector'))
plates = [sheet.dress(panel('plate', 0.36, 0.09, (0, 2.02, 0.42), (0, 1, 0.05)), 'front'), sheet.dress(panel('plate', 0.36, 0.09, (0, -1.755, 0.83), (0, -1, 0.3)), 'rear')]
hub = (bounds(wheel)[0] + bounds(wheel)[1]) / 2
back = hub[1] - 95.02 * 3.84 / 151.1
lo, hi = bounds(steer)
finish('hatch', sheet, body + plates + bulbs, glass, wheel,
       hubs=[(s * hub[0], y, hub[2], y > 0) for y in (hub[1], back) for s in (1, -1)],
       steer=steer, pivot=((lo + hi) / 2, (0, -0.9, 0.42)),
       seats={'driver': ((0.37, -0.02, 0.5), (0, 0, 0)), 'passenger': ((-0.37, -0.02, 0.5), (0, 0, 0))},
       budget=(11000, 400, 400), far=2400, lens=lens, inside=inside, tinted='dark-glass')
