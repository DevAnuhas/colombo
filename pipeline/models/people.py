"""The people of Colombo: `blender -b -P people.py -- office saree ...` builds the looks named, all of them without names."""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tailor import *


# --- Paint -------------------------------------------------------------------------------------------------------------

def skin(source, tone=(0.70, 0.60, 0.56), stubble=0.0):
    files = {k: f'{BODIES}/T_{source}_{k}.png' for k in ('Dark_BaseColor', 'Normal')}

    def draw(t):
        c = sample(files['Dark_BaseColor'], t.uv)
        grey = c @ np.array([0.3, 0.59, 0.11])
        c = (c * 0.8 + grey[:, None] * 0.2) * np.array(tone)
        n = sample(files['Normal'], t.uv) * 2 - 1
        return c, 1, 0, n
    # Faces get looked at, and so do hands.
    return part('skin', draw, SKIN, 0.56, lambda c: 1.9 if c.z > 1.45 and abs(c.x) < 0.12 else 1.15)


def eyes():
    def draw(t):
        return sample(f'{BODIES}/T_Eye_Brown.png', t.uv) * 0.92, 0, 0
    return part('eyes', draw, PLAIN, 0.12, 1.6)


def locks(color='#1c1512', name='hair', sheet=1):
    def draw(t):
        g = sample(f'{BODIES}/T_Hair_{sheet}_BaseColor.png', t.uv).mean(1, keepdims=True)
        n = sample(f'{BODIES}/T_Hair_{sheet}_Normal.png', t.uv) * 2 - 1
        return np.array(rgb(color)) * (0.35 + 1.15 * g), 0, 0, n
    return part(name, draw, PLAIN, 0.55, 0.75)


def cloth_folds(t, body, much=1.0):
    """Creases of a shirt: they fan out from the armpits, hang from the chest and bunch at the elbows and the waist."""
    x = np.abs(t.x)
    trunk = 1 - step(body.shoulder - 0.02, body.shoulder + 0.05, x)
    drop = step(body.arm_z - 0.02, body.crotch + 0.1, t.z)
    q = np.column_stack([t.x + 0.25 * (t.z - body.arm_z) * np.sign(t.x), t.y, t.z])
    hang = ridges(q, (13, 13, 2.6), 1) * 0.0034 * drop + ridges(q, (26, 26, 5), 2) * 0.0011 * drop
    pit = ridges(np.column_stack([x + 0.9 * (t.z - body.arm_z), t.y, x - t.z]), (34, 9, 7), 3) * 0.0026 * np.exp(-(((x - body.shoulder) / 0.07) ** 2)) * step(body.arm_z + 0.03, body.arm_z - 0.05, t.z)
    bend = np.exp(-(((x - body.elbow) / 0.075) ** 2))
    arm = (1 - trunk) * (ridges(t.p, (30, 8, 8), 4) * (0.0012 + 0.0032 * bend) + ridges(t.p, (12, 14, 14), 5) * 0.0016)
    return much * (trunk * (hang + pit) + arm)


def leg_folds(t, body, bottom=0.03, much=1.0):
    q = np.column_stack([t.x, t.y, t.z + 0.35 * np.abs(t.y - 0.0)])
    knee = np.exp(-(((t.z - body.knee) / 0.07) ** 2)) * step(0.05, -0.06, t.y)
    groin = np.exp(-(((t.z - body.crotch) / 0.07) ** 2))
    ankle = step(bottom + 0.2, bottom + 0.03, t.z)
    long = ridges(t.p, (17, 17, 1.7), 6) * 0.0018
    return much * (long + ridges(q, (9, 9, 34), 7) * (0.0005 + 0.0034 * knee + 0.0026 * groin + 0.0036 * ankle) + ridges(q, (22, 22, 30), 8) * 0.0009)


def seam(d, wide=0.0012, deep=0.0011):
    """A stitched line where the distance `d` is nought."""
    return -deep * np.exp(-((d / wide) ** 2))


def shirt_paint(body, name='shirt', bottom=None, sleeve=None, pattern=None, front='buttons', zone=DYE, base='#f2f1ee', pocket=True, extra=None, rough=0.82, cuffs=False):
    bottom = body.crotch + 0.02 if bottom is None else bottom
    sleeve = body.shoulder + 0.62 * (body.elbow - body.shoulder) if sleeve is None else sleeve
    neck = body.joint['neck_01'][2]

    def draw(t):
        c, dye, h = t.flat(base), np.ones(len(t.p)), cloth_folds(t, body)
        x, ahead = np.abs(t.x), t.n[:, 1] > 0.1
        trunk = x < body.shoulder - 0.01
        h = h + seam(t.z - bottom - 0.02) * (x < body.shoulder) + seam(x - sleeve + 0.022) + seam(x - body.shoulder - 0.012) * (np.abs(t.y - body.arm_y) < 0.2)
        h = h + seam(t.y - body.joint['spine_01'][1] - 0.0) * trunk * (np.abs(t.n[:, 0]) > 0.7)
        if pattern:
            c = c * pattern(t)
        if front == 'buttons':
            line = np.abs(t.x)
            h = h + np.where(ahead, 0.0014 * step(0.0175, 0.0155, line) + seam(line - 0.0125), 0)
            for k in range(8):
                d = np.hypot(t.x, t.z - (neck - 0.115 - 0.083 * k))
                on = ahead & (d < 0.0058)
                c[on] = np.array(rgb('#d9d4c8')) * (0.75 + 0.25 * (d[on, None] > 0.002))
                dye[on] = 0.35
                h = h + np.where(ahead, 0.0016 * step(0.0062, 0.005, d), 0)
        if pocket and front == 'buttons':
            u, v = t.x + 0.082, t.z - (body.arm_z - 0.115) # on the wearer's left
            edge = np.maximum(np.abs(u) - 0.052, np.maximum(v - 0.055, -v - 0.062 + 0.35 * np.abs(u)))
            h = h + np.where(ahead & (edge < 0.02), 0.0012 * step(0.001, -0.001, edge) + seam(edge + 0.004) + seam(np.maximum(np.abs(v - 0.036), edge)), 0)
        if front == 'polo':
            line = np.abs(t.x)
            here = ahead & (t.z > neck - 0.2)
            h = h + np.where(here, 0.0014 * step(0.0165, 0.0145, line) + seam(line - 0.012), 0)
            for k in range(3):
                d = np.hypot(t.x, t.z - (neck - 0.1 - 0.04 * k))
                on = ahead & (d < 0.0055)
                c[on] = np.array(rgb('#cfcabd'))
                dye[on] = 0.4
        if cuffs:
            h = h + 0.0016 * step(sleeve - 0.062, sleeve - 0.058, x)
        if extra:
            c, dye, h = extra(t, c, dye, h)
        return c, dye, h
    return part(name, draw, zone, rough)


def trousers_paint(body, name='trousers', base='#ffffff', zone=DYE_2, denim=False, waist=None, bottom=0.03, rough=0.84, crease=True, belt='#1d1713'):
    waist = body.joint['spine_01'][2] - 0.02 if waist is None else waist

    def draw(t):
        c, dye, h = t.flat(base), np.ones(len(t.p)), leg_folds(t, body, bottom)
        ahead, aside = t.n[:, 1] > 0, np.abs(t.n[:, 0]) > 0.75
        mid = np.abs(np.abs(t.x) - body.joint['calf_r'][0])
        h = h + seam(t.y - body.joint['thigh_r'][1]) * aside + seam(t.x) * (t.z > body.crotch + 0.02)
        hip = (t.z > waist - 0.2) & (t.z < waist - 0.035)
        slant = np.abs(t.x) - 0.105 - (waist - 0.04 - t.z) * 0.28 # front pockets
        h = h + np.where(ahead & hip, seam(slant) * 1.6, 0)
        rear = np.maximum(np.abs(np.abs(t.x) - 0.072) - 0.052, np.abs(t.z - (waist - 0.14)) - (0.062 if denim else 0.003))
        h = h + np.where(~ahead & hip, seam(rear, 0.002, 0.0018), 0)
        if denim:
            weave = 0.93 + 0.14 * noise(t.p, (420, 420, 420), 2)
            worn = np.exp(-((mid / 0.05) ** 2)) * (step(body.knee - 0.12, body.knee + 0.02, t.z) * step(waist - 0.05, body.knee + 0.12, t.z)) * ahead
            c = c * (weave * (0.86 + 0.34 * worn + 0.12 * noise(t.p, (9, 9, 6), 4)))[:, None]
            stitch = np.abs(t.y - body.joint['thigh_r'][1] - 0.006) < 0.0011
            c[aside & stitch] = rgb('#b98a4a')
        elif crease:
            h = h + 0.0016 * np.exp(-((mid / 0.004) ** 2)) * step(body.crotch, body.knee + 0.15, t.z)
        band = t.z > waist - 0.036
        if belt:
            c[band] = rgb(belt)
            dye[band] = 0
            h = np.where(band, 0.002, h)
            buckle = band & ahead & (np.abs(t.x) < 0.02)
            c[buckle] = rgb('#b9b3a4')
        else:
            h = h + 0.0014 * band
        return c, dye, h
    return part(name, draw, zone, rough)


def plain(name, color, rough=0.6, zone=PLAIN, dye=0, detail=0.8, bumps=0.0, more=None):
    def draw(t):
        c, h = t.flat(color), ridges(t.p, (40, 40, 40), 9) * bumps
        return more(t, c, h) if more else (c, dye, h)
    return part(name, draw, zone, rough, detail)


def leather(name='shoe', color='#16110e', sole='#0c0b0a', laces=True, rough=0.35):
    def draw(t):
        c, h = t.flat(color), ridges(t.p, (22, 60, 22), 3) * 0.0006
        low = t.z < 0.017
        c[low] = rgb(sole)
        h = h - 0.0016 * np.exp(-(((t.z - 0.019) / 0.002) ** 2))
        if laces:
            x = np.abs(np.abs(t.x) - 0.095)
            on = (t.n[:, 2] > 0.35) & (x < 0.026) & (t.y < 0.03) & (t.y > -0.07)
            h = h + np.where(on, 0.0016 * (np.mod(t.y, 0.014) < 0.006), 0)
        return c, 0, h
    return part(name, draw, PLAIN, rough, 0.8)


def sprig(t, apart, size):
    """A block print: little four-petalled flowers in staggered rows."""
    a = np.where(np.abs(t.n[:, 1]) > 0.6, t.x, t.y)
    row = np.floor(t.z / apart)
    u, v = np.mod(a + row * apart / 2, apart) - apart / 2, np.mod(t.z, apart) - apart / 2
    return np.hypot(u, v) < size * (0.55 + 0.6 * np.abs(np.cos(2 * np.arctan2(v, u))))


def feet(body, kind='shoe', color='#16110e', sole='#0c0b0a', **more):
    out = []
    for side in (-1, 1):
        if kind == 'slipper':
            out.append(made_of(slipper(body, side, f'slipper{side}'), plain('slipper', color, 0.7)))
        else:
            out.append(made_of(shoe(body, side, f'shoe{side}', **more), leather('shoe', color, sole, rough=0.38 if kind == 'shoe' else 0.7)))
    return out


def head(body, style=None, book='Hairstyles_Male', color='#1a1412', beard=None, grey=None, brows=True):
    decimate(body.eyes, 260)
    decimate(body.brows, 460)
    dark = locks(color)
    out = [made_of(body.eyes, eyes()), made_of(body.brows, dark)]
    if style == 'Hair_SlickBack': # comes with bare sides
        out.append(made_of(hair('Hair_Buzzed'), dark))
    if style:
        out.append(made_of(hair(style, book), dark if 'Female' not in book else locks(color, 'hair-2', 2)))
    if beard:
        out.append(made_of(hair(beard), dark))
    return out


# --- Looks -------------------------------------------------------------------------------------------------------------

MALE, FEMALE = 'Regular_Male', 'Regular_Female'


def bare(body, *covered):
    """What is left of the skin; `covered` tells what lies under cloth."""
    body.hide(lambda c: any(f(c) for f in covered))
    return made_of(body.skin, skin(MALE if body.male else FEMALE))


def person(source, **more):
    b = Body(source, **more)
    b.male = source == MALE
    return b


def under_top(b, sleeve, bottom, neck=(0.0, 0.0)):
    return lambda c: bottom + 0.03 < c.z < b.throat[2] + 0.03 and abs(c.x) < sleeve - 0.035 and b.past_neck(np.array(c), *neck) > 0.018


def under_legs(bottom, waist):
    return lambda c: bottom + 0.035 < c.z < waist and abs(c.x) < 0.4


def below(bottom, z=0.09):
    return lambda c: c.z < z


def office():
    """Shirt tucked into pressed trousers, leather shoes."""
    b = person(MALE)
    waist, long = b.joint['spine_01'][2] - 0.01, b.wrist + 0.005
    top = made_of(shirt(b, bottom=waist - 0.035, sleeve=long, tuck=waist, cuff=0.004, belly=0.012), shirt_paint(b, bottom=waist - 0.03, sleeve=long, cuffs=True))
    neck = made_of(collar(b), 'shirt')
    legs = made_of(trousers(b, waist=waist), trousers_paint(b, waist=waist))
    finish('office', b, [bare(b, under_top(b, long, waist - 0.1), under_legs(-1, waist)), *head(b, 'Hair_SlickBack'), top, neck, legs, *feet(b)])


def casual():
    """T-shirt, jeans and rubber slippers."""
    b = person(MALE)
    bottom, sleeve = b.crotch + 0.045, b.shoulder + 0.17
    line = (0.026, 0.022)
    top = made_of(shirt(b, bottom=bottom, sleeve=sleeve, neck=line, cuff=0.022), shirt_paint(b, bottom=bottom, sleeve=sleeve, front=None))
    ribs = made_of(band(b, 'band', *line), 'shirt')
    legs = made_of(trousers(b), trousers_paint(b, denim=True, belt=None))
    finish('casual', b, [bare(b, under_top(b, sleeve, bottom, line), under_legs(0.05, 1.05)), *head(b, 'Hair_Buzzed'), top, ribs, legs, *feet(b, 'slipper', '#23262b')], floor=0.016)


def polo():
    """Polo shirt over chinos, and a beard."""
    b = person(MALE)
    bottom, sleeve = b.crotch + 0.03, b.shoulder + 0.18

    def stripes(t, c, dye, h):
        on = (t.z > b.arm_z - 0.13) & (t.z < b.arm_z - 0.085) & (np.abs(t.x) < b.shoulder + 0.02) | (np.abs(np.abs(t.x) - sleeve + 0.012) < 0.009)
        c[on] = c[on] * 0.45
        return c, dye, h
    top = made_of(shirt(b, bottom=bottom, sleeve=sleeve, cuff=0.014, belly=0.022), shirt_paint(b, bottom=bottom, sleeve=sleeve, front='polo', extra=stripes))
    neck = made_of(collar(b, stand=0.024, fold=0.036), 'shirt')
    legs = made_of(trousers(b), trousers_paint(b, crease=False))
    finish('polo', b, [bare(b, under_top(b, sleeve, bottom), under_legs(-1, 1.05)), *head(b, 'Hair_SimpleParted', beard='Hair_Beard'), top, neck, legs, *feet(b, 'shoe', '#3b2417', '#1b120c')])


def sarong():
    """An older man in a short-sleeved shirt and a checked sarong."""
    b = person(MALE)
    bottom, sleeve = b.crotch + 0.0, b.shoulder + 0.185
    checks = lambda t: (0.8 + 0.2 * (np.mod(t.x + 0.5 * t.y, 0.045) > 0.004) * (np.mod(t.z, 0.045) > 0.004))[:, None]
    top = made_of(shirt(b, bottom=bottom, sleeve=sleeve, belly=0.035, cuff=0.024, ease=0.015), shirt_paint(b, bottom=bottom, sleeve=sleeve, pattern=checks))
    neck = made_of(collar(b, opening=0.4), 'shirt')

    def weave(t):
        c = t.flat('#ffffff')
        u, v = np.mod(t.uv[:, 0], 0.105) / 0.105, np.mod(t.uv[:, 1], 0.105) / 0.105
        dark = 0.5 * ((u > 0.1) & (u < 0.34)) + 0.5 * ((v > 0.1) & (v < 0.34))
        c = c * (1 - 0.62 * dark)[:, None]
        fine = (np.abs(u - 0.62) < 0.018) | (np.abs(v - 0.62) < 0.018) | (np.abs(u - 0.7) < 0.012) | (np.abs(v - 0.7) < 0.012)
        c[fine] = rgb('#e8dcc0')
        folds = ridges(np.column_stack([t.x, t.y, t.z]), (15, 15, 1.5), 3) * 0.004 + ridges(t.p, (6, 6, 14), 4) * 0.002 * step(0.5, 0.2, t.z)
        return c, np.where(fine, 0.2, 1), folds
    part('sarong', weave, DYE_2, 0.85)
    wrap_ = lambda turn, down: 0.016 * np.exp(-(((turn - math.pi / 2 - 0.35) / 0.22) ** 2)) * (0.4 + down) + 0.004 * np.sin(turn * 5 + 1) * down
    cloth = made_of(hem(skirt(b, 'sarong', top=b.hip + 0.06, bottom=0.075, hang=0.13, pleats=wrap_)), 'sarong')
    finish('sarong', b, [bare(b, under_top(b, sleeve, bottom), under_legs(0.13, 1.0)), *head(b, 'Hair_Balding', color='#77736d', beard='Hair_Moustache'), top, neck, cloth, *feet(b, 'slipper', '#3a2a20')], floor=0.016)


def player():
    """You: T-shirt, dark jeans, trainers and a day pack."""
    b = person(MALE)
    bottom, sleeve = b.crotch + 0.045, b.shoulder + 0.165
    line = (0.024, 0.018)
    top = made_of(shirt(b, bottom=bottom, sleeve=sleeve, neck=line, cuff=0.02, ease=0.011), shirt_paint(b, bottom=bottom, sleeve=sleeve, front=None))
    ribs = made_of(band(b, 'band', *line), 'shirt')
    legs = made_of(trousers(b, foot=0.068, knee=0.066), trousers_paint(b, denim=True, belt=None))

    def zips(t, c, h):
        seams = np.abs(np.abs(t.x) - 0.112) < 0.0022
        zip_ = (np.abs(t.z - (b.joint['neck_01'][2] - 0.17)) < 0.0035) & (t.y < 0)
        c[zip_] = rgb('#8a8f96')
        return c, 0, h - 0.001 * seams
    bag = [made_of(o, plain('strap', '#1a222c', 0.8) if o.name.startswith('strap') else plain('bag', '#24303d', 0.72, bumps=0.0008, more=zips)) for o in pack(b, [top])]
    finish('player', b, [bare(b, under_top(b, sleeve, bottom, line), under_legs(-1, 1.05)), *head(b, 'Hair_SimpleParted', color='#15100e'), top, ribs, legs, *bag, *feet(b, 'trainer', '#e6e2d8', '#f4f2ec', ease=0.009)], near=9500)


def officer():
    """A traffic policeman: khaki, white sleeves, white helmet, dark glasses, tall black boots."""
    b = person(MALE)
    waist, long = b.joint['spine_01'][2] - 0.01, b.wrist - 0.01
    label = os.path.join(SOURCES, 'decals/helmet.png')

    def sleeves(t, c, dye, h):
        x = np.abs(t.x)
        white = x > b.shoulder - 0.012
        t_ = step(b.shoulder - 0.015, b.shoulder - 0.009, x)[:, None]
        c = c * (1 - t_) + np.array(rgb('#eceae4')) * t_
        patch = np.hypot(x - b.shoulder - 0.085, (t.y - b.arm_y - 0.0)) # the round badge on the sleeve
        on = white & (patch < 0.034) & (t.n[:, 2] > 0.2)
        c[on] = np.where((patch[on] > 0.028)[:, None], rgb('#c9a44a'), rgb('#1b2a5c'))
        ahead, trunk = t.n[:, 1] > 0.1, x < b.shoulder - 0.02
        flap = np.maximum(np.abs(x - 0.082) - 0.05, np.abs(t.z - b.arm_z + 0.078) - 0.016)
        h = h + np.where(ahead & trunk & (np.abs(flap) < 0.02), 0.0016 * step(0.001, -0.001, flap), 0)
        name = ahead & (np.abs(t.x - 0.082) < 0.036) & (np.abs(t.z - b.arm_z + 0.05) < 0.0075)
        c[name] = rgb('#15161a')
        bars = trunk & (t.n[:, 2] > 0.55) & (np.abs(t.y - b.arm_y - 0.0) < 0.024) & (x > 0.09)
        c[bars] = np.array(rgb('#4e3f28'))
        return c, dye * 0, h + 0.0015 * bars
    top = made_of(shirt(b, bottom=waist - 0.035, sleeve=long, tuck=waist, cuff=0.006, belly=0.016),
                  shirt_paint(b, bottom=waist - 0.03, sleeve=long, cuffs=True, base='#6f5937', zone=PLAIN, extra=sleeves))
    neck = made_of(collar(b, opening=0.2), 'shirt')
    legs = made_of(trousers(b, waist=waist, bottom=0.34, knee=0.076, foot=0.0, legs_ease=0.009), trousers_paint(b, waist=waist, bottom=0.33, base='#7a603a', zone=PLAIN, belt='#0f0f10'))
    shaft = b.piece('boot', lambda c: (c[:, 2] > 0.05) & (c[:, 2] < 0.45), [((0, 0, 0.4), (0, 0, 1), lambda p: p[:, 2] > -1)])
    p, n = coords(shaft).astype(np.float64), outward(shaft)
    place(shaft, soften(shaft, p, 6) + n * 0.017)
    boots = [made_of(hem(shaft), leather('shoe', '#0d0d0e', '#0a0a0a', laces=False, rough=0.24)), *feet(b, 'shoe', '#0d0d0e', high=0.11)]
    leather('shoe', '#0d0d0e', '#0a0a0a', laces=False, rough=0.24)
    shell, lining, peak, mid = helmet(b)

    def white(t):
        c = t.flat('#f1f1ee')
        a, z = np.arctan2(t.x, t.y - mid[1]), t.z - mid[2]
        u, v = 0.5 - a / 1.15, (z - 0.062) / 0.034 # reads from the front
        on = (np.abs(u - 0.5) < 0.5) & (np.abs(v - 0.5) < 0.5) & (t.y > mid[1])
        if on.any():
            c[on] = sample(label, np.column_stack([u[on], v[on]]))
        return c, 0, 0
    part('helmet', white, PLAIN, 0.2, 1.1)
    hat = [made_of(shell, 'helmet'), made_of(peak, plain('peak', '#17181a', 0.35)), made_of(lining, 'peak')]
    chin = made_of(rigid(wrap(tube('chin', [(-0.088, mid[1] + 0.01, mid[2] - 0.09), (-0.05, mid[1] + 0.045, mid[2] - 0.155), (0, mid[1] + 0.06, mid[2] - 0.17), (0.05, mid[1] + 0.045, mid[2] - 0.155), (0.088, mid[1] + 0.01, mid[2] - 0.09)], 0.005, 5)), 'Head'), 'peak')
    glasses = made_of(shades(b), plain('shades', '#08090b', 0.08))
    gloves = b.piece('glove', lambda c: np.abs(c[:, 0]) > b.wrist - 0.04)
    place(gloves, coords(gloves) + outward(gloves) * 0.0025)
    gloves = made_of(gloves, plain('glove', '#141416', 0.5, bumps=0.0006))
    hide = [under_top(b, long, waist - 0.1), under_legs(-1, waist), lambda c: abs(c.x) > b.wrist - 0.05, lambda c: c.z > mid[2] + 0.07]
    finish('officer', b, [bare(b, *hide), *head(b, None, color='#17120f', beard='Hair_Moustache'), top, neck, legs, *boots, *hat, chin, glasses, gloves], near=9500)


def bun(b, color='#17110f'):
    """Hair drawn back into a bun."""
    h = b.joint['Head']
    cap = hair('Hair_BuzzedFemale', 'Hairstyles_Female')
    n = outward(cap)
    place(cap, coords(cap) + n * 0.007)
    ball = box('bun', (0.095, 0.075, 0.085), (0, h[1] - 0.125, h[2] + 0.075), 0.036, segments=4)

    def strands(t):
        back = np.column_stack([t.x * 60, (t.y + t.z) * 9, (t.z - t.y) * 9])
        g = noise(back, seed=2)
        return np.array(rgb(color)) * (0.6 + 0.9 * g)[:, None], 0, ridges(back, (1, 1, 1), 5) * 0.0011
    part('strands', strands, PLAIN, 0.42, 0.9)
    return [made_of(cap, 'strands'), made_of(rigid(wrap(ball), 'Head'), 'strands')]


def saree():
    """A saree, its fall over the left shoulder."""
    b = person(FEMALE)
    waist, sleeve = b.joint['spine_01'][2] + 0.03, b.shoulder + 0.13
    line = (0.03, 0.04)
    blouse = made_of(shirt(b, 'blouse', bottom=waist + 0.085, sleeve=sleeve, neck=line, ease=0.006, cuff=0.006, hang=0.9), shirt_paint(b, 'blouse', bottom=waist + 0.085, sleeve=sleeve, front=None, zone=DYE_2))
    pleats = lambda turn, down: 0.011 * np.exp(-(((turn - math.pi / 2) / 0.3) ** 2)) * (0.6 + 0.4 * np.cos((turn - math.pi / 2) * 46)) * (0.5 + down) + 0.004 * np.sin(turn * 7) * down
    around = skirt(b, 'saree', top=waist, bottom=0.035, ease=0.014, start=0.008, hang=0.15, pleats=pleats, around=84, rows=24)

    def silk(length=None):
        def draw(t):
            c = t.flat('#ffffff') * (0.92 + 0.1 * noise(t.p, (60, 60, 8), 3))[:, None]
            if length is not None: # the fall: borders along both edges, a broad one at the end
                edge = np.minimum(t.uv[:, 0], length[0] - t.uv[:, 0])
                end = length[1] - t.uv[:, 1]
                gold = (edge < 0.026) | (end < 0.13)
                motif = np.mod(t.uv[:, 1] + 0 * edge, 0.04) < 0.02
                h = ridges(np.column_stack([t.uv[:, 0], t.uv[:, 1], 0 * end]), (26, 1.6, 1), 2) * 0.0032
            else:
                low = t.z - 0.035
                gold = low < 0.06
                motif = np.mod(np.arctan2(t.y, t.x) * 0.2, 0.04) < 0.02
                h = ridges(t.p, (16, 16, 1.3), 4) * 0.0036
            c[gold] = np.array(rgb('#b98e3c')) * np.where(motif[gold], 1.0, 0.78)[:, None]
            spot = ~gold & sprig(t, 0.075, 0.0075)
            c[spot] = rgb('#c9a765')
            return c, np.where(gold | spot, 0.12, 1.0), h
        return draw
    part('saree', silk(), DYE, 0.6)
    made_of(hem(around, 0.003), 'saree')
    j, sh = b.joint['neck_01'], b.shoulder
    # From the right hip across the front to the left shoulder (at -x) and down the back.
    upper = [(0.17, -0.02, waist + 0.02), (0.12, 0.12, waist + 0.07), (0.02, 0.16, waist + 0.17), (-0.045, 0.14, b.arm_z - 0.06), (-0.075, 0.06, b.arm_z + 0.06), (-0.075, -0.05, b.arm_z + 0.03), (-0.05, -0.13, b.arm_z - 0.12), (-0.04, -0.15, b.arm_z - 0.33), (-0.03, -0.16, b.arm_z - 0.56)]
    lower = [(0.18, -0.02, waist - 0.13), (0.13, 0.12, waist - 0.09), (-0.03, 0.15, waist - 0.02), (-0.15, 0.1, waist + 0.16), (-sh - 0.012, 0.04, b.arm_z + 0.04), (-sh - 0.012, -0.03, b.arm_z + 0.02), (-0.18, -0.1, b.arm_z - 0.14), (-0.2, -0.13, b.arm_z - 0.35), (-0.2, -0.14, b.arm_z - 0.58)]
    fall = ribbon(b, 'fall', upper, lower, 0.013, over=[around, blouse], rows=54, across=11, smooth_=3, drop_from=36)
    size = np.array([l.uv[:] for l in fall.data.uv_layers['src'].data]).max(0)
    part('fall', silk(size), DYE, 0.6)
    made_of(hem(fall, 0.003), 'fall')
    flat_sandal = feet(b, 'slipper', '#6b4a2c')
    finish('saree', b, [bare(b, under_top(b, sleeve, waist + 0.085, line), under_legs(0.1, waist)), *head(b), *bun(b), blouse, around, fall, *flat_sandal], floor=0.016, near=9500)


def frock():
    """A plain blouse and a skirt over the knee."""
    b = person(FEMALE)
    waist, sleeve = b.joint['spine_01'][2] + 0.035, b.shoulder + 0.14
    line = (0.026, 0.02)
    top = made_of(shirt(b, bottom=waist - 0.035, sleeve=sleeve, tuck=waist, neck=line, hang=0.5, cuff=0.02), shirt_paint(b, bottom=waist - 0.03, sleeve=sleeve, front=None, pocket=False))
    ribs = made_of(band(b, 'band', *line), 'shirt')

    def print_(t):
        c = t.flat('#ffffff')
        return c, 1.0, ridges(t.p, (17, 17, 1.6), 4) * 0.0044 + 0.002 * (t.z > waist - 0.025)
    part('skirt', print_, DYE_2, 0.82)
    waves = lambda turn, down: 0.011 * np.sin(turn * 9 + 0.6) * down
    low = made_of(hem(skirt(b, 'skirt', top=waist, bottom=b.knee - 0.09, hang=0.02, flare=0.045, pleats=waves, around=72, rows=16)), 'skirt')
    finish('frock', b, [bare(b, under_top(b, sleeve, waist - 0.1, line), under_legs(b.knee - 0.02, waist)), *head(b, 'Hair_Long', 'Hairstyles_Female'), top, ribs, low, *feet(b, 'slipper', '#2b211c')], floor=0.016)


def kurta():
    """A long top over leggings."""
    b = person(FEMALE)
    split, sleeve, bottom = b.crotch + 0.06, b.shoulder + 0.3, b.knee + 0.03
    line = (0.022, 0.05)

    def yoke(t, c, dye, h):
        v = (np.abs(t.x) < 0.045) & (t.n[:, 1] > 0.1) & (t.z > b.arm_z - 0.16)
        rim = (np.abs(np.abs(t.x) - 0.045) < 0.005) & (t.n[:, 1] > 0.1) & (t.z > b.arm_z - 0.16) | (np.abs(np.abs(t.x) - sleeve + 0.02) < 0.012)
        flower = sprig(t, 0.05, 0.0085) & ~v
        c[flower | rim] = rgb('#efe3c2')
        c[v] = c[v] * 0.72
        return c, np.where(flower | rim, 0.15, dye), h
    top = made_of(shirt(b, bottom=split, sleeve=sleeve, neck=line, hang=0.22, cuff=0.02, ease=0.012), shirt_paint(b, bottom=-1, sleeve=sleeve, front=None, extra=yoke))
    low = made_of(hem(skirt(b, 'kurta', top=split + 0.012, bottom=bottom, below=top, ease=0.022, hang=0.0, flare=0.015, rows=12, pleats=lambda turn, down: 0.006 * np.sin(turn * 6) * down)), 'shirt')
    legs = made_of(trousers(b, bottom=0.075, knee=0.0, foot=0.042, legs_ease=0.007), trousers_paint(b, bottom=0.075, crease=False, belt=None))
    finish('kurta', b, [bare(b, under_top(b, sleeve, split, line), under_legs(0.085, 1.0)), *head(b, 'Hair_Ponytail_2', 'Hairstyles_Female'), top, low, legs, *feet(b, 'slipper', '#5a3a26')], floor=0.016)


def abaya():
    """A long black abaya and a headscarf."""
    b = person(FEMALE)
    split, sleeve = b.crotch + 0.12, b.wrist + 0.0
    gown = made_of(shirt(b, 'gown', bottom=split, sleeve=sleeve, hang=0.1, cuff=0.032, ease=0.016), shirt_paint(b, 'gown', bottom=-1, sleeve=sleeve, front=None, base='#17171b', zone=PLAIN, rough=0.74))
    low = made_of(hem(skirt(b, 'low', top=split + 0.012, bottom=0.03, below=gown, ease=0.03, hang=0.0, flare=0.04, pleats=lambda turn, down: 0.012 * np.sin(turn * 8) * down)), 'gown')

    def draw(t):
        return t.flat('#ffffff'), 1, ridges(np.column_stack([t.x, t.y, t.z - np.abs(t.x) * 0.8]), (11, 11, 30), 4) * 0.0026
    part('scarf', draw, DYE, 0.78, 1.0)
    over = made_of(scarf(b, gown), 'scarf')
    h = b.joint['Head'][2]
    finish('abaya', b, [bare(b, under_top(b, sleeve, split), under_legs(0.09, 1.0), lambda c: c.z > h - 0.1 and (c.y < 0.03 or math.hypot(c.x / 0.062, (c.z - h - 0.075) / 0.088) > 1.4)), *head(b), gown, low, over, *feet(b, 'shoe', '#151212')], near=9000)


LOOKS = {f.__name__: f for f in (office, casual, polo, sarong, player, officer, saree, frock, kurta, abaya)}
if __name__ == '__main__':
    asked = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    for look in asked or LOOKS:
        PARTS.clear()
        LOOKS[look]()
