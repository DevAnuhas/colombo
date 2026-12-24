"""ProPolyModels' Suzuki Carry, without its Turkish plates and with its wheels where they belong."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

reset()
everything = load('5c0007c0')
parts = {o.name.removeprefix('Object_'): o for o in everything}
drop([parts.pop(k) for k in ('134', '18', '123', '90', '137', '140', '141', '12', '35', '38', '58')]) # plates, badges and loose ends
tyres = [parts[k] for k in ('5', '25', '47', '51')]
SCALE = 0.0101
settle(list(parts.values()), MIRROR @ facing(-1, -1) @ Matrix.Diagonal((SCALE, SCALE, SCALE, 1)), tyres)
WHEELS = ['6', '5', '9', '15', '25', '26', '29', '32', '41', '44', '47', '48', '51', '52', '55', '61']
rolling = [parts.pop(k) for k in WHEELS]
# The body sits too high on its wheels, and is a little squat.
transform(parts.values(), Matrix.Translation((0, 0, 0.24)) @ Matrix.Scale(1.09, 4, (0, 0, 1)) @ Matrix.Translation((0, 0, -0.42)))
transform([parts[k] for k in ('73', '76', '79', '82')], Matrix.Translation((0, 0, 0.13)))

sheet = Sheet(1024, 1024)


sheet.picture('stop', image(4), size=(256, 256), rough=0.2)
sheet.picture('signal', image(3), size=(256, 256), rough=0.2)
sheet.picture('lights', image(1), size=(256, 256), rough=0.08)
sheet.picture('front', decal('car-front'), size=(256, 64), rough=0.45)
sheet.picture('rear', decal('car-rear'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('chrome', '#8f9396', 0.15, 0.9)
sheet.flat('rim', '#a7abae', 0.4, 0.7)
sheet.flat('rim-dark', '#5c5f62', 0.5, 0.6)
sheet.flat('grey', '#2a2b2d', 0.7)
sheet.lamp('lights', 0, 1, 0, 1, HEAD)
sheet.lamp('stop', 0, 1, 0.34, 0.68, TAIL)
sheet.lamp('signal', 0, 1, 0, 1, AMBER)
CELL = {'Chrome': 'chrome', 'Black': 'trim', 'S_Boya': 'paint', '10_-_Default': 'amber', '13_-_Default': 'black', 'Material_326': 'glass', 'Lights': 'lights',
        'Signal': 'signal', 'Stop': 'stop', 'Rims': 'rim', 'Rims_Gray': 'rim-dark', 'Tires': 'rubber', 'Gray': 'grey', 'mirror': 'mirror'}

wheel = []
for o in rolling:
    lo, hi = bounds([o])
    if (lo + hi)[0] > 0 and (lo + hi)[1] > 0:
        wheel.append(sheet.dress(o, CELL))
    else:
        drop([o])
glass, body, steer = [], [], []
for k, o in parts.items():
    if k == '96':
        steer.append(sheet.dress(o, CELL))
    elif o.data.materials[0].name == 'Material_326':
        glass.append(sheet.dress(o, 'glass'))
    else:
        decimate(o, max(300, triangles(o) // 3))
        body.append(sheet.dress(o, CELL))
lo, hi = bounds(wheel)
hub = (lo + hi) / 2 - (0.03, 0, 0)
hub[2] = (hi[2] - lo[2]) / 2
plates = [sheet.dress(panel('plate', 0.34, 0.085, (0, 1.69, 0.42), (0, 1, 0)), 'front'), sheet.dress(panel('plate', 0.34, 0.085, (0, -1.66, 0.42), (0, -1, 0)), 'rear')]
lo, hi = bounds(steer)
finish('van', sheet, body + plates, glass, wheel,
       hubs=[(s * hub[0], s2 * hub[1], hub[2], s2 > 0) for s2 in (1, -1) for s in (1, -1)],
       steer=steer, pivot=((lo + hi) / 2, (0, -0.6, 0.8)),
       seats={'driver': ((0.33, 0.62, 0.7), (0, 0, 0)), 'passenger': ((-0.33, 0.62, 0.7), (0, 0, 0))},
       budget=(24000, 1500, 500), far=2800, tinted='dark-glass')
