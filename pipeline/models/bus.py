"""The Lanka Ashok Leyland Viking of the Sri Lanka Transport Board, built from photographs. Its wheels are own.guest's."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

reset()
wheel_parts = [o for o in load('14fe03d7') if o.name in ('Object_10', 'Object_11')]
drop([o for o in list(bpy.data.objects) if o not in wheel_parts])
transform(wheel_parts, MIRROR @ facing(1, 0) @ Matrix.Scale(0.0875, 4))
wheel, others = [], []
for o in wheel_parts:
    for p in loose(o):
        (wheel if coords(p).mean(0)[0] > 0.4 else others).append(p)
drop(others)

sheet = Sheet(1024, 1024)


def centres(base, orm):
    """Blue wheel centres turn grey."""
    blue = np.clip((base[..., 2] - base[..., 0] - 0.1) / 0.2, 0, 1)[..., None]
    orm[..., 1] = 0.6
    return base * (1 - blue) + base.max(2, keepdims=True) * np.float32(rgb('#8c8f92')) * blue, orm


sheet.picture('wheel', image(1), size=(512, 512), edit=centres)
sheet.picture('board', decal('board'), size=(512, 86), rough=0.4)
sheet.picture('sltb', decal('sltb'), size=(256, 170), rough=0.3)
sheet.picture('leyland', decal('leyland'), size=(512, 28), rough=0.35)
sheet.picture('depot', decal('depot'), size=(256, 64), rough=0.45)
sheet.picture('front', decal('bus-front'), size=(256, 64), rough=0.45)
sheet.picture('rear', decal('bus-rear'), size=(256, 64), rough=0.45)
sheet.basics()
sheet.flat('red', '#b8141b', 0.28)
sheet.flat('blue', '#1c2c80', 0.3)
sheet.flat('silver', '#c4c8ca', 0.35, 0.3)
sheet.flat('fog', '#f2c21a', 0.15)
sheet.flat('grille', '#26282b', 0.45, 0.2)
sheet.flat('vinyl', '#4a2a22', 0.6)
sheet.flat('floor', '#4b4a47', 0.85)
sheet.flat('ceiling', '#d8d2c0', 0.8)

# --- The shell -----------------------------------------------------------------------------------------------------------
# One skin round the whole bus: `u` runs along the plan from the middle of the front, positive on the right, and `v` is height.
HALF, FRONT, BACK, RF, RR = 1.24, 5.3, -5.3, 0.3, 0.16
FLOOR, SILL, TOP, EAVES, CREST = 0.42, 1.55, 2.36, 2.52, 3.04
A = HALF - RF # flat part of the front
B = A + RF * math.pi / 2 # where the side starts
C = B + (FRONT - RF) - (BACK + RR) # where it ends
D = C + RR * math.pi / 2
END = D + HALF - RR


def plan(u):
    s, d = (1 if u >= 0 else -1), abs(u)
    if d < A:
        x, y = d, FRONT - 0.05 * (d / A) ** 2
    elif d < B:
        a = (d - A) / RF
        x, y = A + RF * math.sin(a), FRONT - 0.05 * (B - d) / (B - A) - RF * (1 - math.cos(a))
    elif d < C:
        x, y = HALF, FRONT - RF - (d - B)
    elif d < D:
        a = (d - C) / RR
        x, y = HALF - RR * (1 - math.cos(a)), BACK + RR * (1 - math.sin(a))
    else:
        x, y = HALF - RR - (d - D), BACK
    return s * x, y


def shell(u, v, out=0.0):
    """`out` lifts things off the skin."""
    x, y = plan(u)
    if out:
        ax, ay = plan(u - 0.01)
        bx, by = plan(u + 0.01)
        n = Vector((ay - by, bx - ax)).normalized() * out
        x, y = x + n.x, y + n.y
    t = max(0, min(1, (v - 1.5) / 1))
    return x * (1 - 0.045 * t), y * (1 - (0.016 if y > 0 else 0.006) * t), v


at = lambda y: B + (FRONT - RF) - y # `u` on the right side
AXLES = (3.72, -1.88)
R = 0.5


def corners(u0, u1, v0, v1, r=0.07):
    out = []
    for cu, cv, a0 in ((u1 - r, v1 - r, 0), (u0 + r, v1 - r, 1), (u0 + r, v0 + r, 2), (u1 - r, v0 + r, 3)):
        out += [(cu + math.cos((a0 + k / 3) * math.pi / 2) * r, cv + math.sin((a0 + k / 3) * math.pi / 2) * r) for k in range(4)]
    return out


arch = lambda y, s: [(s * at(y) + s * math.cos(a) * -0.66, 0.44 + math.sin(a) * 0.66) for a in np.linspace(0.06, math.pi - 0.06, 13)]
right = [p for y in AXLES for p in [(at(y) - 0.66, FLOOR), *arch(y, 1), (at(y) + 0.66, FLOOR)]]
outline = [(0, FLOOR), *right, (END, FLOOR), (END, EAVES), (0, EAVES), (-END, EAVES), (-END, FLOOR), *[(-u, v) for u, v in reversed(right)]]

BAYS = [(3.86 - 1.1 * k, 2.86 - 1.1 * k) for k in range(8)]
DOORS = (1, 6)
screens = [corners(s * 0.08 if s > 0 else -0.95, 0.95 if s > 0 else -0.08, SILL + 0.03, 2.44, 0.13) for s in (-1, 1)]
quarters = [corners(min(s * 1.03, s * 1.3), max(s * 1.03, s * 1.3), SILL + 0.06, 2.34, 0.07) for s in (-1, 1)]
sides, doors = [], []
for s in (-1, 1):
    cab = (at(4.86), at(4.0))
    for k, (u0, u1) in enumerate([cab, *((at(a), at(b)) for a, b in BAYS)]):
        if s < 0 and k - 1 in DOORS:
            doors.append(corners(-u1, -u0, FLOOR + 0.06, TOP + 0.03, 0.06))
        else:
            sides.append(corners(min(s * u0, s * u1), max(s * u0, s * u1), SILL, TOP, 0.06))
rears = [corners(min(s * (END - 0.95), s * (END - 0.08)), max(s * (END - 0.95), s * (END - 0.08)), SILL + 0.06, TOP, 0.1) for s in (-1, 1)]
holes = [*screens, *quarters, *sides, *rears, *doors]
skin, panes = sheet_of('skin', outline, holes, shell, 0.17)
drop(panes[-len(doors):])
panes = panes[:-len(doors)]

body, inside = [], []
add = lambda o, cell, into=body: into.append(sheet.dress(o, cell)) or o
fine = lambda o, cell: add(o, cell, inside) # only up close
for o in (skin, *panes):
    only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.004)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
thicken(skin, 0.03)
add(skin, 'red')

# The roof, ring by ring from the eaves to a ridge.
around = np.linspace(-END, END, 141)
rings = []
for k in range(9):
    a = k / 8 * math.pi / 2
    out, up = max(0, math.cos(a)) ** 0.42, math.sin(a) ** 0.9
    rings.append([Vector((shell(u, EAVES)[0] * (0.05 + 0.95 * out), shell(u, EAVES)[1] * (0.93 + 0.07 * out), EAVES + (CREST - EAVES) * up)) for u in around])
n = len(around)
add(mesh('roof', [p for ring in rings for p in ring], [(i * n + j, i * n + j + 1, i * n + n + j + 1, i * n + n + j) for i in range(8) for j in range(n - 1)] + [tuple(range(8 * n, 9 * n))]), 'red')
add(mesh('ceiling', [Vector((p.x * 0.97, p.y * 0.985, p.z - 0.05)) for ring in rings for p in ring], [(i * n + j, i * n + n + j, i * n + n + j + 1, i * n + j + 1) for i in range(8) for j in range(n - 1)] + [tuple(range(8 * n, 9 * n))[::-1]]), 'ceiling', inside)
for y in (2.4, -0.4, -3.2):
    add(box('hatch', (0.7, 0.75, 0.07), (0, y, CREST + 0.02), 0.02), 'red')


def band(u0, u1, v0, v1, cell, out=0.021, step=0.35, picture=False):
    us = np.linspace(u0, u1, max(2, int(abs(u1 - u0) / step) + 1))
    flip = 1 if picture else 0
    points = [shell(u, v, out) for u in us for v in (v0, v1)]
    uv = [((i / (len(us) - 1) if not flip else 1 - i / (len(us) - 1)), v) for i in range(len(us)) for v in (0, 1)]
    return add(mesh('band', points, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(len(us) - 1)], uv), cell)


# Mouldings under the windows and along the skirt, with the blue flash between them.
SKIP = [(-at(b), -at(a)) for a, b in (BAYS[k] for k in DOORS)]


def girdle(v0, v1, cell, parts, out=0.021):
    for u0, u1 in parts:
        band(u0, u1, v0, v1, cell, out)


def clear(u0, u1):
    """The stretch without the doorways."""
    out, at_ = [], u0
    for a, b in sorted(SKIP):
        if u0 < a and b < u1:
            out.append((at_, a + 0.02))
            at_ = b - 0.02
    return [*out, (at_, u1)]


everywhere = [(0.0, END), *clear(-END, 0)]
girdle(1.455, 1.5, 'silver', everywhere, 0.03)
girdle(1.17, 1.2, 'silver', [(at(4.9), END), *clear(-END, -at(4.9))], 0.03)
girdle(1.235, 1.42, 'blue', [(at(4.4), END), *clear(-END, -at(4.4))])
girdle(2.47, 2.495, 'silver', everywhere, 0.026)
for s in (-1, 1):
    u = s * at(0.62)
    band(u - 0.42, u + 0.42, 0.97, 1.53, 'sltb', 0.036, 0.3, True)

# Aluminium window frames with a bar across, black rubbers round the big ones.
for loop in sides:
    us, vs = [p[0] for p in loop], [p[1] for p in loop]
    fine(tube('frame', [shell(u, v, 0.012) for u, v in loop], 0.017, 5, closed=True, bend=1), 'silver')
    fine(tube('frame', [shell(min(us), 2.02, 0.004), shell(max(us), 2.02, 0.004)], 0.013, 5, bend=1), 'silver')
    fine(tube('frame', [shell(sum(us) / len(us), SILL, 0.004), shell(sum(us) / len(us), 2.02, 0.004)], 0.012, 5, bend=1), 'silver')
for loop in [*screens, *quarters, *rears]:
    add(tube('rubber', [shell(u, v, 0.012) for u, v in loop], 0.017, 5, closed=True, bend=1), 'black')
for loop in doors:
    us = [p[0] for p in loop]
    add(tube('jamb', [shell(u, v, 0.008) for u, v in loop], 0.018, 5, closed=True, bend=1), 'silver')
    for u in (min(us) + 0.12, max(us) - 0.12):
        x, y, _ = shell(u, 1.5)
        fine(tube('grab', [(x * 0.97, y, 0.75), (x * 0.95, y, 2.25)], 0.016, 6, bend=1), 'steel')
    for k in range(2):
        x, y, _ = shell((min(us) + max(us)) / 2, 1)
        add(box('step', (0.34, 0.96, 0.04), (x * 0.86 + 0.24 * k, y, 0.47 + 0.24 * k), 0.008), 'floor')

# --- The face --------------------------------------------------------------------------------------------------------------
Y = FRONT
add(box('sign', (1.92, 0.24, 0.37), (0, Y - 0.12, 2.68), 0.04, (0.05, 0, 0), 3), 'red')
add(box('sign', (1.8, 0.02, 0.31), (0, Y + 0.002, 2.68), 0.008, (0.05, 0, 0)), 'black')
add(panel('board', 1.74, 0.29, (0, Y + 0.0135, 2.68), (0, 1, 0.05)), 'board')
band(-0.86, 0.86, 1.452, 1.505, 'leyland', 0.034, 0.12, True)
for x, w in ((0, 0.68), (-0.69, 0.62), (0.69, 0.62)): # grilles
    y, turn = Y + 0.016 - 0.05 * (x / A) ** 2, -0.1 * x / A ** 2
    add(box('grille', (w, 0.06, 0.46 if x == 0 else 0.38), (x, y - 0.015, 1.18 if x == 0 else 1.22), 0.012, (0, 0, turn)), 'black')
    for k in range(8 if x == 0 else 7):
        fine(box('slat', (w - 0.06, 0.022, 0.018), (x, y + 0.02, (0.99 if x == 0 else 1.055) + 0.055 * k), 0, (0.4, 0, turn)), 'grille')
    for e in (-1, 0, 1):
        fine(box('slat', (0.014, 0.024, 0.36), (x + e * w * 0.31, y + 0.02 - e * w * 0.31 * -turn, 1.21), 0, (0, 0, turn)), 'grille')
add(disc('badge', 0.062, 0.016, (0, Y + 0.035, 1.24), 'Y', 20, 0.004), 'steel')
for s in (-1, 1):
    y = Y - 0.012
    add(box('panel', (0.54, 0.05, 0.27), (s * 0.79, y - 0.018, 0.83), 0.02, (0, 0, -s * 0.07)), 'red')
    for x in (0.67, 0.9):
        add(disc('ring', 0.1, 0.05, (s * x, y + 0.01 - (x - 0.67) * 0.05, 0.85), 'Y', 22, 0.012), 'steel')
        add(disc('lamp', 0.083, 0.02, (s * x, y + 0.034 - (x - 0.67) * 0.05, 0.85), 'Y', 22, 0.008), 'bulb')
    add(disc('ring', 0.066, 0.05, (s * 0.44, Y + 0.02, 0.72), 'Y', 16, 0.008), 'steel')
    add(disc('fog', 0.055, 0.02, (s * 0.44, Y + 0.042, 0.72), 'Y', 16, 0.006), 'fog')
    add(box('blinker', (0.07, 0.03, 0.24), (s * 1.08, Y - 0.11, 0.9), 0.01, (0, 0, -s * 0.5)), 'amber')
    # Mirrors on long arms.
    add(tube('arm', [(s * 1.13, Y - 0.16, 2.3), (s * 1.36, Y + 0.12, 2.32), (s * 1.42, Y + 0.14, 2.2), (s * 1.42, Y + 0.14, 1.72)], 0.014, 6, bend=2), 'black')
    add(box('mirror', (0.2, 0.05, 0.36), (s * 1.42, Y + 0.14, 1.96), 0.02, (0, 0, s * 0.12)), 'black')
    add(panel('mirror', 0.17, 0.32, (s * 1.417, Y + 0.1125, 1.96), (-s * 0.12, -1, 0)), 'mirror')
    fine(tube('wiper', [(s * 0.3, Y + 0.03, SILL - 0.0), (s * 0.42, Y + 0.035, 1.8), (s * 0.55, Y + 0.02, 2.12)], 0.009, 5, bend=1), 'black')
    # Behind.
    for z, cell in ((0.98, 'tail'), (0.82, 'amber'), (0.68, 'tail')):
        add(disc('lamp', 0.06, 0.04, (s * 0.98, BACK - 0.02, z), 'Y', 18, 0.01), cell)
add(box('bumper', (2.42, 0.13, 0.2), (0, Y + 0.035, 0.53), 0.05, segments=3), 'black')
add(box('bumper', (2.42, 0.12, 0.18), (0, BACK - 0.03, 0.5), 0.05, segments=3), 'black')
add(panel('front', 0.42, 0.105, (0, Y + 0.022, 0.86), (0, 1, 0)), 'front')
add(panel('depot', 0.4, 0.1, (-0.93, Y + 0.103, 0.54), (0, 1, 0)), 'depot')
add(panel('rear', 0.42, 0.105, (0, BACK - 0.035, 0.86), (0, -1, 0)), 'rear')
add(box('engine', (1.5, 0.03, 0.36), (0, BACK - 0.005, 1.2), 0.01), 'trim')

# --- Underneath and inside ---------------------------------------------------------------------------------------------------
add(box('chassis', (1.3, 9.6, 0.3), (0, 0, 0.72)), 'trim')
for y in AXLES:
    add(box('well', (2.36, 1.3, 0.03), (0, y, 1.12)), 'trim')
    for e in (-1, 1):
        add(box('well', (2.36, 0.03, 0.62), (0, y + e * 0.66, 0.82)), 'trim')
    add(disc('axle', 0.09, 2.0, (0, y, R), 'X', 10), 'trim')
add(box('floor', (2.0, 10.3, 0.05), (0.18, -0.05, 0.98)), 'floor')
add(box('floor', (0.42, 2.0, 0.05), (-1.0, 4.1, 0.98)), 'floor')
add(box('floor', (0.42, 3.9, 0.05), (-1.0, -0.62, 0.98)), 'floor')
seats = {}
for k, (y0, _) in enumerate(BAYS):
    for s in (-1, 1):
        if s < 0 and k in DOORS:
            continue
        for part, dy in enumerate((-0.3, -0.85) if k else (-0.6,)):
            y, x = y0 + dy, s * 0.76
            add(box('seat', (0.84, 0.4, 0.1), (x, y, 1.42), 0.025, segments=1), 'vinyl', inside)
            add(box('back', (0.84, 0.08, 0.52), (x, y - 0.22, 1.7), 0.025, (-0.14, 0, 0), 1), 'vinyl', inside)
            add(tube('rail', [(x - 0.38, y - 0.25, 1.9), (x - 0.38, y - 0.27, 2.02), (x + 0.38, y - 0.27, 2.02), (x + 0.38, y - 0.25, 1.9)], 0.013, 5, bend=1), 'steel', inside)
            add(box('leg', (0.6, 0.06, 0.4), (x, y, 1.18)), 'black', inside)
            if part == 0 and k % 2 == (s > 0):
                seats[f'passenger.{len(seats)}'] = ((s * 0.98, y - 0.02, 1.47), (0, 0, 0))
for s in (-1, 1):
    add(tube('rail', [(s * 0.32, -4.8, 2.5), (s * 0.32, 3.3, 2.5)], 0.016, 6, bend=1), 'steel', inside)
    for y in (2.5, 0.3, -2.0, -4.2):
        add(tube('rail', [(s * 0.32, y, 1.0), (s * 0.32, y, 2.5)], 0.016, 6, bend=1), 'steel', inside)
add(box('dash', (2.2, 0.34, 0.42), (0, 4.98, 1.4), 0.05), 'trim')
add(box('cowl', (0.7, 1.0, 0.42), (0, 4.5, 1.2), 0.06), 'trim')
add(box('seat', (0.5, 0.46, 0.12), (0.7, 4.12, 1.36), 0.03), 'vinyl')
add(box('back', (0.5, 0.1, 0.6), (0.7, 3.86, 1.68), 0.03, (-0.12, 0, 0)), 'vinyl')
axis, centre = Vector((0, -0.42, 1)).normalized(), Vector((0.7, 4.66, 1.72))
side_, up_ = Vector((1, 0, 0)), axis.cross(Vector((1, 0, 0)))
steer = [tube('hoop', [centre + (side_ * math.cos(a) + up_ * math.sin(a)) * 0.24 for a in np.linspace(0, math.tau, 20, endpoint=False)], 0.015, 7, closed=True, bend=1)]
steer += [tube('spoke', [centre - axis * 0.05, centre + (side_ * math.cos(a) + up_ * math.sin(a)) * 0.235], 0.011, 5, bend=1) for a in (0.3, math.pi - 0.3, -math.pi / 2)]
for o in steer:
    sheet.dress(o, 'black')
add(tube('column', [centre - axis * 0.05, centre - axis * 0.6], 0.03, 7, bend=1), 'black')

for o in panes:
    sheet.dress(o, 'glass')
for o in wheel:
    sheet.dress(o, 'wheel')
finish('ctb-bus', sheet, body, panes, wheel,
       hubs=[(s * 1.05, y, R, y > 0) for y in AXLES for s in (1, -1)],
       steer=steer, pivot=(centre, axis),
       seats={'driver': ((0.7, 4.14, 1.42), (0, 0, 0)), **seats},
       budget=(30000, 1800, 600), far=3600, tinted='dark-glass', inside=inside,
       skin=lambda p: 0.72 if abs(p.x) > 1.17 or p.y > 5.2 else 0) # what lies on the skin would darken it
