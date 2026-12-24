"""The patrol bike of the Sri Lanka Police: Silas6's motorcycle in white, with panniers, blue lamps and a beacon on a pole."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

SCALE = 0.92
reset()
everything = load('693e83d8')
settle(everything, Matrix.Scale(SCALE, 4), [o for o in everything if o.data.materials[0].name == 'Wheels'])

sheet = Sheet(1024, 1024)


def props(base, orm):
    """A chrome pipe, painted bars, two clocks and somebody else's number plate."""
    h, w = base.shape[:2]
    base = np.array(base)
    base[int(0.24 * h):int(0.35 * h), int(0.4 * w):int(0.51 * w)] = 0.16
    light = np.clip((base.mean(2) - 0.75) / 0.15, 0, 1)
    orm[..., 1] = np.where(light > 0.5, 0.25, 0.5)
    orm[..., 2] = light
    return np.where(light[..., None] > 0.5, base * 0.75, base * 0.4), orm


def engine(base, orm):
    orm[..., 1] = np.clip(orm[..., 1], 0.4, 0.8)
    orm[..., 2] = 0.55
    return base * 0.42, orm


sheet.picture('props', image(4), image(5), image(6), (512, 512), edit=props)
sheet.picture('engine', image(13), image(14), image(15), (512, 512), edit=engine)
sheet.picture('police', decal('police'), size=(256, 64), rough=0.3)
sheet.picture('plate', decal('bike-front'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('white', '#f1f4f6', 0.25)
sheet.flat('vinyl', '#17181a', 0.6)
sheet.flat('rim', '#1b1c1f', 0.35, 0.6)
sheet.flat('blue', '#1763d8', 0.12, lamp=STROBE)
sheet.flat('beacon', '#1450c8', 0.1, lamp=STROBE_2)
sheet.flat('screen', '#b9c6cc', 0.04)

body, bars, wheel, glass = [], [], [], []
for whole in everything:
    kind = whole.data.materials[0].name
    for o in loose(whole):
        lo, hi = bounds([o])
        middle = (lo + hi) / 2
        if kind == 'Wheels':
            if middle[1] > 0:
                drop([o])
                continue
            hub_y, r = middle[1], (hi[2] - lo[2]) / 2
            sheet.dress(o, lambda f: 'rubber' if math.hypot(f.center.y - hub_y, f.center.z - r) > r * 0.76 else 'rim')
            wheel.append(o)
        elif kind == 'Glass':
            glass.append(sheet.dress(o, 'screen'))
        elif kind == 'Lights':
            if middle[1] > 0:
                drop([o]) # it gets one big headlamp instead
            else:
                body.append(sheet.dress(o, 'tail'))
        elif kind == 'Engine1':
            body.append(sheet.dress(o, 'engine'))
        elif kind == 'Main':
            body.append(sheet.dress(o, 'vinyl'))
        elif kind == 'Main2': # the front mudguard turns with the wheel
            (bars if hi[2] < 0.67 and middle[1] > 0 else body).append(sheet.dress(o, 'white'))
        elif kind == 'Shiny_props':
            (bars if middle[1] > 0 else body).append(sheet.dress(o, 'props'))
        elif bounds([o])[0][1] > 0.55 * SCALE:
            bars.append(sheet.dress(o, 'steel' if hi[0] - lo[0] < 0.01 else 'trim'))
        elif hi[1] < -0.5 * SCALE and hi[0] - lo[0] < 0.01: # the rear brake disc
            body.append(sheet.dress(o, 'steel'))
        else:
            body.append(sheet.dress(o, 'trim'))

add = lambda o, cell: body.append(sheet.dress(o, cell))
# A taller screen, as patrol bikes have.
for o in glass:
    low = bounds([o])[0][2]
    o.data.transform(Matrix.Translation((0, 0, low)) @ Matrix.Diagonal((1.05, 1, 1.45, 1)) @ Matrix.Translation((0, 0, -low)))
for s in (-1, 1):
    add(box('pannier', (0.2, 0.46, 0.33), (s * 0.335, -0.66, 0.72), 0.05, (0, s * 0.05, 0), 3), 'white')
    add(box('seam', (0.206, 0.466, 0.012), (s * 0.335, -0.66, 0.76), 0.004, (0, s * 0.05, 0), 1), 'black')
    add(panel('police', 0.3, 0.075, (s * 0.439, -0.66, 0.69), (s, 0, -0.05)), 'police')
    add(tube('rail', [(s * 0.23, -0.4, 0.86), (s * 0.46, -0.4, 0.84), (s * 0.475, -0.42, 0.56), (s * 0.475, -0.88, 0.56), (s * 0.46, -0.92, 0.84), (s * 0.2, -0.93, 0.86)], 0.011, 7, bend=3), 'black')
    # Crash bars and the blue lamp on them.
    add(tube('bar', [(s * 0.1, 0.42, 0.72), (s * 0.3, 0.44, 0.66), (s * 0.31, 0.4, 0.45), (s * 0.1, 0.3, 0.36)], 0.013, 7, bend=3), 'steel')
    add(disc('shell', 0.072, 0.06, (s * 0.31, 0.47, 0.6), 'Y', 18, 0.012), 'steel')
    add(disc('lamp', 0.062, 0.012, (s * 0.31, 0.504, 0.6), 'Y', 18, 0.005), 'blue')
    add(box('blinker', (0.07, 0.03, 0.035), (s * 0.215, 0.5, 0.93), 0.01), 'amber')
add(box('rack', (0.3, 0.34, 0.025), (0, -0.84, 0.925), 0.008), 'black')
add(box('radio', (0.27, 0.3, 0.14), (0, -0.85, 1.005), 0.03, segments=3), 'white')
add(panel('police', 0.22, 0.055, (0, -1.003, 1.01), (0, -1, 0)), 'police')
add(tube('pole', [(-0.19, -0.93, 0.8), (-0.19, -0.94, 1.2), (-0.19, -0.95, 1.6)], 0.014, 8, bend=1), 'steel')
add(disc('foot', 0.055, 0.05, (-0.19, -0.95, 1.61), 'Z', 18, 0.008), 'black')
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.052)
dome = bpy.context.object
dome.data.transform(Matrix.Translation((-0.19, -0.95, 1.7)) @ Matrix.Diagonal((1, 1, 1.4, 1)))
add(dome, 'beacon')
front = [o for o in body if o.name.startswith('defaultMaterial')]
add(drape('bezel', front, 0.27, 0.15, (0, 0.925), 22, 0.007), 'black')
add(drape('lens', front, 0.24, 0.122, (0, 0.925), 22, 0.014), 'bulb')
add(drape('police', front, 0.2, 0.05, (0, 1.045), 0, 0.006), 'police')
add(drape('plate', front, 0.2, 0.05, (0, 0.815), 0, 0.012), 'plate')
add(panel('plate', 0.2, 0.05, (0, -1.066, 0.565), (0, -1, 0.3)), 'plate')

lo, hi = bounds(wheel)
r = (hi[2] - lo[2]) / 2
back = (lo[1] + hi[1]) / 2
finish('police', sheet, body, glass, wheel,
       hubs=[(0, back + 1.67 * SCALE, r, True), (0, back, r, False)],
       steer=bars, pivot=((0, 0.36, 0.95), (0, -0.42, 1)),
       seats={'driver': ((0, -0.22, 0.83), (0, 0, 0)), 'passenger': ((0, -0.55, 0.88), (0, 0, 0))},
       budget=(17000, 1600, 5200), far=2400, reach=0.4)
