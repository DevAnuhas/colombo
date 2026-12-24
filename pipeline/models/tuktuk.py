"""The Bajaj RE every Colombo three-wheeler driver has: Hariharan's model minus its machine gun, plus a canvas hood."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

reset()
parts = {o.name.removeprefix('defaultMaterial').lstrip('.'): o for o in load('22f4f16b')}
drop([o for o in parts.values() if o.data.materials[0].name == 'MiniGun01'])
parts = {k: bpy.data.objects.get('defaultMaterial.' + k) for k in map('{:03}'.format, range(26, 66))}
SCALE = 2.635 / 10.93
transform(parts.values(), Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Scale(SCALE, 4))

# The roll cage goes, except for the posts and the rail behind the driver. So do the grilles over the headlamps.
cage = loose(parts.pop('038'))
stay = []
for o in cage:
    lo, hi = bounds([o])
    post = hi[2] < 1.6 and lo[2] > 0.7 and hi[0] - lo[0] < 0.08 and hi[1] - lo[1] < 0.08 and abs(lo[0]) > 0.3
    rail = 0.9 < lo[2] and hi[2] < 1.12 and lo[1] < 0.05 and lo[1] > -0.05
    if post or rail or hi[2] < 0.55:
        stay.append(o)
drop([o for o in cage if o not in stay])

def group(*keys):
    return [parts.pop(k) for k in keys]

drop(group('039', '043')) # the front wheel is one more of the rear ones
wheel = [o for key in ('040', '044') for o in loose(parts.pop(key))]
left = [o for o in wheel if coords(o).mean(0)[0] < 0]
wheel = [o for o in wheel if o not in left]
drop(left)
glass = group('055', '054')
steer = group('027', '037', '059', '063')

# --- Pictures ----------------------------------------------------------------------------------------------------------
sheet = Sheet(2048, 1024)


def fresh_paint(base, orm):
    """Clean red panels under the owner's colour: no race number, no rust, a little less wear along the edges."""
    red = redness(base)
    h, w = red.shape
    whole = grow(grow((red > 0.4).astype(np.float32), 24), -22)
    box_ = lambda x0, x1, y0, y1: (slice(int((1 - y1) * h), int((1 - y0) * h)), slice(int(x0 * w), int(x1 * w)))
    for area in (box_(0.18, 0.4, 0.0, 0.16), box_(0.18, 0.4, 0.27, 0.42)): # "24" on either side, top left of the picture
        near = grow((red[area] > 0.4).astype(np.float32), 26)
        whole[area] = np.maximum(whole[area], near)
    whole = np.maximum(whole, red)[..., None]
    grey = base.mean(2, keepdims=True)
    black = np.clip(grey * 0.3, 0.05, 0.16) * np.float32([1, 1, 1.03])
    base = black * (1 - whole) + 0.97 * whole
    orm[..., 0] = whole[..., 0]
    orm[..., 1] = np.where(whole[..., 0] > 0.5, 0.27, np.clip(orm[..., 1], 0.5, 0.75))
    orm[..., 2] *= 0.1
    return base, orm


def seats(base, orm):
    h, w = base.shape[:2]
    base = base * np.float32([0.62, 0.66, 0.7]) # black-brown vinyl instead of saddle leather
    orm[..., 1] = np.clip(orm[..., 1], 0.45, 0.8)
    orm[..., 2] *= 0.2
    return base, orm


def metal(base, orm):
    return base * 0.55, orm


def interior(base, orm):
    base, blue = base.copy(), base[..., 2] - base[..., 0]
    base[blue > 0.05] = 0.03 # gun controls
    orm[..., 2] *= 0.25
    return base * 0.7, orm


sheet.picture('body', image(3), image(4), image(5), (1024, 1024), edit=fresh_paint)
sheet.picture('seat', image(9), image(10), image(11), (512, 512), edit=seats)
sheet.picture('cabin', image(18), image(19), image(20), (512, 512), edit=interior)
sheet.picture('slogan', decal('slogan'), size=(512, 96), rough=0.85)
sheet.picture('metal', image(6), image(7), image(8), (256, 256), edit=metal)
sheet.picture('lens', image(12), image(13), image(14), (256, 256))
sheet.picture('plate-front', decal('tuktuk-front'), size=(256, 64), rough=0.45)
sheet.picture('plate-rear', decal('tuktuk-rear'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('canvas', '#1b1c1e', 0.88)
sheet.flat('piping', '#d9d7cf', 0.6)
sheet.flat('frame', '#1a1b1d', 0.4, 0.5)
sheet.flat('vinyl', '#c9ced0', 0.12)

BY_MATERIAL = {'Tuk_Bdy_02': 'body', 'Body_Metal_03': 'metal', 'TireandSeats': 'seat', 'Interior_Set2': 'cabin', 'LighTex_And_number': 'lens', 'Lights_Winshield': 'lens'}

# --- Hood ----------------------------------------------------------------------------------------------------------------
# Horizontal U-shaped rings from the rim of the tub to the ridge: `u` runs from the front on the left (-) round the back to
# the front on the right (+) in metres, `v` from 0 at the rim to 1 at the ridge.
RIM, SHOULDER, RIDGE = 0.785, 1.22, 1.695
LONG = 0.86 # of `u` from the middle of the back to where the sides start
CORNER = -0.8 # y of that point


def ring(v):
    if v < 0.42:
        t = v / 0.42
        return RIM + (SHOULDER - RIM) * t, 0.555 + 0.045 * math.sin(t * math.pi / 2), -1.315 + 0.05 * t * t
    a = (v - 0.42) / 0.58 * math.pi / 2
    across = max(0, math.cos(a))
    return SHOULDER + (RIDGE - SHOULDER) * math.sin(a) ** (2 / 2.5), 0.6 * across ** (2 / 2.9), CORNER - (1.265 + CORNER) * across ** (2 / 2.2)


FRONT = 0.655
BOWS = (0.12, -0.36, -0.8)


def hood(u, v):
    v = min(max(v, 0), 1)
    z, wide, back = ring(v)
    s, d = math.copysign(1, u), abs(u)
    if d <= LONG:
        f = d / LONG * math.pi / 2
        x, y = wide * math.sin(f) ** (2 / 3.4), CORNER - (CORNER - back) * max(0, math.cos(f)) ** (2 / 3.4)
    else:
        x, y = wide, CORNER + d - LONG
    if v > 0.42: # cloth sags between the bows
        near = min(abs(y - b) for b in (*BOWS, FRONT))
        z -= 0.016 * min(1, near / 0.2) ** 1.4 * (v - 0.42) / 0.58
    ripple = 0.0035 * math.sin(9 * u + 5 * v) * math.sin(13 * v + 2.1 * u)
    return s * (x + ripple), y + ripple * (d < LONG), z


GUTTER = 0.605 # `v` of the edge over the doors
along = lambda y: LONG + y - CORNER


def door_edge(t):
    """The back of the door opening, from the tub up to the gutter."""
    return along(-0.56 + 0.05 * t + 0.33 * t ** 8), GUTTER * t


right_edge = [door_edge(k / 14) for k in range(15)]
left_edge = [(-u, v) for u, v in reversed(right_edge)]
end = along(FRONT)
outline = [*right_edge, (end, GUTTER), (end, 0.72), (end, 0.86), (end, 1), (LONG, 1), (0, 1), (-LONG, 1), (-end, 1), (-end, 0.86), (-end, 0.72), (-end, GUTTER), *left_edge]


def rounded(u0, u1, v0, v1, r=0.07, skew=0.0):
    out = []
    for cu, cv, a0 in ((u1 - r, v1 - r, 0), (u0 + r, v1 - r, 1), (u0 + r, v0 + r, 2), (u1 - r, v0 + r, 3)):
        for k in range(5):
            a = (a0 + k / 4) * math.pi / 2
            v = cv + math.sin(a) * r
            out.append((cu + math.cos(a) * r + skew * (v - v0), v))
    return out


quarter = rounded(along(-0.88), along(-0.64), 0.2, 0.52, 0.05, 0.22)
windows = [rounded(-0.43, 0.43, 0.27, 0.53, 0.05), quarter, [(-u, v) for u, v in reversed(quarter)]]
cloth, clear = sheet_of('hood', outline, windows, hood, 0.062)
only(cloth)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.remove_doubles(threshold=0.004)
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
thicken(cloth, 0.008)
trim = []
edge = lambda points, r=0.0055, lift=0.004: tube('piping', [Vector(hood(u, v)) * 1 + Vector((math.copysign(lift, u), 0, 0)) for u, v in points], r, 6, bend=2)
trim += [edge([*right_edge, (along(0.1), GUTTER), (along(0.35), GUTTER), (end, GUTTER)]), edge([*left_edge[::-1], (-along(0.1), GUTTER), (-along(0.35), GUTTER), (-end, GUTTER)])]
trim.append(tube('piping', [hood(u, 0.0) for u in np.linspace(-right_edge[0][0], right_edge[0][0], 25)], 0.006, 6, bend=2))
arch = lambda y, inset, v0=GUTTER - 0.05: [Vector(hood(s * along(y), v)) * 1 - Vector((s * inset, 0, inset * 0.9 * (v > 0.7))) for s, v in [(-1, v0 + (1 - v0) * k / 9) for k in range(9)] + [(1, 1 - (1 - v0) * k / 9) for k in range(10)]]
trim.append(tube('piping', arch(FRONT, -0.003), 0.007, 6, bend=2))
seams = [tube('seam', w, 0.006, 5, closed=True, bend=1) for w in [[hood(*p) for p in loop[::2]] for loop in windows]]

bars = [tube('bow', arch(y, 0.022), 0.011, 7, bend=2) for y in BOWS]
bars.append(tube('bow', [Vector(hood(u, GUTTER)) * 0.985 for u in np.linspace(-end, end, 40)], 0.011, 7, bend=1))
for s in (-1, 1):
    bars.append(tube('post', [(s * 0.5, -1.05, 0.76), (s * 0.53, -1.04, 1.2), (s * 0.52, -0.98, 1.46)], 0.012, 8))
# The road side of a Colombo tuk is barred, so passengers get out on the pavement. We drive on the left.
bars += [tube('gate', [(0.5, -0.02, z), (0.545, -0.2, z), (0.555, -0.4, z), (0.53, -0.55, z)], 0.011, 8) for z in (0.93, 1.08)]
bars.append(tube('grab', [(-0.36, 0.0, 1.14), (-0.36, 0.045, 1.14), (0, 0.05, 1.145), (0.36, 0.045, 1.14), (0.36, 0.0, 1.14)], 0.011, 8))

# Mirrors on the windscreen posts, as big as on the real thing.
mirrors, faces = [], []
for s in (-1, 1):
    mirrors += [box('mirror', (0.125, 0.055, 0.185), (s * 0.71, 0.735, 1.365), 0.02, (0.04, 0, s * 0.18), 3),
                tube('stalk', [(s * 0.56, 0.7, 1.33), (s * 0.62, 0.735, 1.31), (s * 0.69, 0.745, 1.33)], 0.011, 7),
                tube('stalk', [(s * 0.565, 0.7, 1.42), (s * 0.62, 0.73, 1.42), (s * 0.69, 0.745, 1.4)], 0.009, 7)]
    faces.append(panel('reflection', 0.1, 0.155, (s * 0.7065, 0.7055, 1.364), (-s * 0.18, -1, -0.04)))

# --- Who wears what ------------------------------------------------------------------------------------------------------
body = []
wear = lambda o, cell: (sheet.dress(o, cell), body.append(o))
for o in stay:
    wear(o, 'frame')
for key, o in list(parts.items()):
    cell = BY_MATERIAL[o.data.materials[0].name]
    lo, hi = bounds([o])
    if key == '033':
        cell = 'paint' # the windscreen surround, body colour like the real one
    elif key == '041':
        cell = 'rubber'
    elif key == '053':
        cell = lambda f, o=o: 'tail'
    elif key == '052':
        cell = 'amber'
    elif key == '048' or key == '049':
        cell = 'lens'
    elif key in ('051',):
        cell = 'black'
    wear(o, cell)
wear(cloth, lambda f: 'canvas')
for o in trim:
    wear(o, 'piping')
for o in seams:
    wear(o, 'black')
for o in bars:
    wear(o, 'frame')
for o in mirrors:
    wear(o, 'black')
for o in faces:
    wear(o, 'mirror')
wear(panel('plate', 0.34, 0.085, (0, 1.078, 1.03), (0, 1, 0.12)), 'plate-front')
wear(panel('plate', 0.34, 0.085, (0, -1.345, 0.665), (0, -1, 0)), 'plate-rear')
strip = [(u, v) for u in np.linspace(-0.41, 0.41, 13) for v in (0.045, 0.145, 0.235)]
laid = [Vector(hood(-u, v)) for u, v in strip]
laid = [p + Vector((p.x * 0.012, -0.008, 0)) for p in laid]
wear(mesh('slogan', laid, [(3 * i + j, 3 * i + j + 1, 3 * i + j + 4, 3 * i + j + 3) for i in range(12) for j in range(2)], [(1 - (i // 3) / 12, (0, 0.52, 1)[i % 3]) for i in range(39)]), 'slogan')

for o in glass:
    sheet.dress(o, 'glass')
for o in clear:
    only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    sheet.dress(o, 'vinyl')
for g in (wheel, steer):
    for o in g:
        sheet.dress(o, BY_MATERIAL)
R = 0.211
finish('tuktuk', sheet, body, glass + clear, wheel,
       hubs=[(0, 1.059, R, True), (0.575, -0.921, R, False), (-0.575, -0.921, R, False)],
       steer=steer, pivot=((0, 0.93, 0.6), (0, -0.33, 1)),
       seats={'driver': ((0, 0.2, 0.8), (0, 0, 0)), 'passenger': ((0.0, -0.74, 0.74), (0, 0, 0))},
       budget=(24000, 1500, 3000), far=2800, tinted='dark-glass', heads=[(0.343, 0.793, 0.062)])
