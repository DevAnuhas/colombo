"""Dressmaking for people.py: takes one of Quaternius' base characters and cuts clothes from the shape of its body.

People face +Y here (-Z in the app), so their right hand is at +X. They stand with their arms out, which is the pose all the
motion is measured from. Every piece is an object whose material names the `PARTS` entry that paints it.
"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from mathutils import Quaternion
from mathutils.bvhtree import BVHTree

LIMBS = ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball']
BONES = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head'] + [f'{b}_{s}' for s in 'lr' for b in LIMBS]
PARENT = {'spine_01': 'pelvis', 'spine_02': 'spine_01', 'spine_03': 'spine_02', 'neck_01': 'spine_03', 'Head': 'neck_01'}
for s in 'lr':
    PARENT |= {f'clavicle_{s}': 'spine_03', f'upperarm_{s}': f'clavicle_{s}', f'lowerarm_{s}': f'upperarm_{s}', f'hand_{s}': f'lowerarm_{s}',
               f'thigh_{s}': 'pelvis', f'calf_{s}': f'thigh_{s}', f'foot_{s}': f'calf_{s}', f'ball_{s}': f'foot_{s}'}
FINGERS = ('index', 'middle', 'ring', 'pinky', 'thumb')
PEOPLE = os.path.join(SOURCES, 'people')
BODIES = os.path.join(PEOPLE, 'Base Characters/Exports/Godot - UE')
TURN = Matrix.Rotation(math.pi, 4, 'Z')
SKIN, DYE, DYE_2, PLAIN = 0, 1, 2, 3 # what an instance may recolour
PARTS = {}


def step(a, b, x):
    t = np.clip((np.asarray(x, np.float64) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def part(name, paint, zone=PLAIN, rough=0.8, detail=1.0):
    """Something with a surface of its own. `paint` gets a `Spot` and returns colour, how much of the dye shows, and height."""
    PARTS[name] = dict(paint=paint, zone=zone, rough=rough, detail=detail)
    return name


def made_of(o, name):
    o.data.materials.clear()
    o.data.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), np.int32))
    return o


def place(o, points):
    o.data.vertices.foreach_set('co', np.asarray(points, np.float32).ravel())
    o.data.update()
    return o


def outward(o):
    n = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('normal', n)
    return n.reshape(-1, 3).astype(np.float64)


def weights(o):
    out = np.zeros((len(o.data.vertices), len(BONES)))
    names = {g.index: g.name for g in o.vertex_groups}
    for v in o.data.vertices:
        for g in v.groups:
            name = names[g.group]
            if name not in BONES: # fingers, toes and the root go with the bone they hang on
                name = 'hand' + name[-2:] if name.startswith(FINGERS) else 'ball' + name[-2:] if name.startswith('ball') else 'pelvis'
            out[v.index, BONES.index(name)] += g.weight
    return out / np.maximum(out.sum(1, keepdims=True), 1e-9)


def weigh(o, w):
    o.vertex_groups.clear()
    groups = [o.vertex_groups.new(name=b) for b in BONES]
    for i, row in enumerate(w):
        for b in np.nonzero(row > 0.004)[0]:
            groups[b].add([i], float(row[b]), 'REPLACE')
    return o


def rigid(o, bone):
    return weigh(o, np.eye(len(BONES))[[BONES.index(bone)] * len(o.data.vertices)])


def soften(o, points, times=8, pull=0.5, rim=None):
    """Even out bumps. What is on the `rim` only heeds its neighbours there."""
    e = np.array([x.vertices[:] for x in o.data.edges])
    if rim is not None:
        on = rim[e]
        inner, border, mixed = e[~on.any(1)], e[on.all(1)], e[on[:, 0] != on[:, 1]]
        free = np.where(rim[mixed[:, 0]], mixed[:, 1], mixed[:, 0])
        edge = mixed.sum(1) - free
        a = np.concatenate([inner[:, 0], inner[:, 1], border[:, 0], border[:, 1], free])
        b = np.concatenate([inner[:, 1], inner[:, 0], border[:, 1], border[:, 0], edge])
        q, count = np.array(points, np.float64), np.bincount(a, minlength=len(points))[:, None]
        for _ in range(times):
            total = np.zeros_like(q)
            np.add.at(total, a, q[b])
            q = q + pull * (np.where(count > 0, total / np.maximum(count, 1), q) - q)
        return q
    count = np.bincount(e.ravel(), minlength=len(points))[:, None]
    p = np.array(points, np.float64)
    for _ in range(times):
        total = np.zeros_like(p)
        np.add.at(total, e[:, 0], p[e[:, 1]])
        np.add.at(total, e[:, 1], p[e[:, 0]])
        p = p + pull * (total / np.maximum(count, 1) - p)
    return p


class Outline:
    """How wide a body is about an axis: the convex outline of every slice, as radii. Points are (a, b, height)."""
    def __init__(self, points, lo, hi, step_=0.01, thick=0.018, around=72, upright=False):
        self.lo, self.step, self.around = lo, step_, around
        n = int((hi - lo) / step_) + 1
        turns = np.arange(around) / around * math.tau
        ways = np.stack([np.cos(turns), np.sin(turns)], 1)
        reach = 1 / np.maximum(np.cos(turns[:, None] - turns[None]), 1e-6) # from radius angle to edge angle
        reach[np.cos(turns[:, None] - turns[None]) < 0.05] = np.inf
        self.r, self.c = np.zeros((n, around)), np.zeros((n, 2))
        for i in range(n):
            p = points[np.abs(points[:, 2] - lo - i * step_) < thick][:, :2]
            if len(p) < 4:
                self.r[i], self.c[i] = self.r[i - 1], self.c[i - 1]
                continue
            self.c[i] = (p.min(0) + p.max(0)) / 2
            if upright:
                self.c[i, 0] = 0
            support = ((p - self.c[i]) @ ways.T).max(0)
            self.r[i] = (support[None] * reach).min(1)
        self.blur(2)

    def blur(self, sigma):
        k = np.exp(-0.5 * (np.arange(-6, 7) / sigma) ** 2)
        k /= k.sum()
        for a in (self.r, self.c):
            p = np.pad(a, ((6, 6), (0, 0)), mode='edge')
            a[:] = sum(w * p[i:len(p) - 12 + i] for i, w in enumerate(k))

    def hang(self, slope, up=False):
        """Cloth falls from the widest place above; `slope` is how fast it comes back in. The other way round with `up`."""
        order = range(1, len(self.r)) if up else range(len(self.r) - 2, -1, -1)
        for i in order:
            self.r[i] = np.maximum(self.r[i], self.r[i - 1 if up else i + 1] - slope * self.step)
        self.blur(1.5)
        return self

    def _row(self, h):
        t = np.clip((np.asarray(h) - self.lo) / self.step, 0, len(self.r) - 1.001)
        i = t.astype(int)
        return i, t - i

    def centre(self, h):
        i, f = self._row(h)
        return self.c[i] * (1 - f)[:, None] + self.c[i + 1] * f[:, None]

    def width(self, h, turn):
        i, f = self._row(h)
        t = np.mod(turn / math.tau, 1) * self.around
        j = t.astype(int) % self.around
        g, k = t - np.floor(t), (j + 1) % self.around
        return (self.r[i, j] * (1 - g) + self.r[i, k] * g) * (1 - f) + (self.r[i + 1, j] * (1 - g) + self.r[i + 1, k] * g) * f

    def push(self, p, ease, least=0):
        """Move points (a, b, height) out to the outline. `ease` and `least` radius may differ from point to point."""
        c = self.centre(p[:, 2])
        rel = p[:, :2] - c
        turn = np.arctan2(rel[:, 1], rel[:, 0])
        r = np.maximum(self.width(p[:, 2], turn), least) + ease
        return np.column_stack([c[:, 0] + np.cos(turn) * r, c[:, 1] + np.sin(turn) * r, p[:, 2]])


class Body:
    def __init__(self, source, curl=0.55, slim=0.007):
        reset()
        bpy.ops.import_scene.gltf(filepath=f'{BODIES}/{source}_FullBody.gltf')
        rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
        drop([o for o in bpy.data.objects if o.name.startswith('Icosphere')])
        # Hands hang half closed, or they would look like paddles.
        for b in rig.pose.bones:
            b.rotation_mode = 'QUATERNION'
            if b.name.startswith(FINGERS) and 'leaf' not in b.name:
                bend = (0.25 if b.name.startswith('thumb') else 1.0) * curl
                b.rotation_quaternion = Quaternion((1, 0, 0), bend) @ b.rotation_quaternion
        bpy.context.view_layer.update()
        meshes = [o for o in bpy.data.objects if o.type == 'MESH']
        for o in meshes:
            only(o)
            for m in list(o.modifiers):
                bpy.ops.object.modifier_apply(modifier=m.name)
            o.data.transform(TURN @ o.matrix_world)
            o.parent, o.matrix_world = None, Matrix()
            layers = o.data.uv_layers
            while len(layers) > 1:
                layers.remove(layers[-1])
            layers[0].name = 'src'
            for a in [a.name for a in o.data.color_attributes]:
                o.data.color_attributes.remove(o.data.color_attributes[a])
            if o.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            bm = bmesh.new()
            bm.from_mesh(o.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5) # the file cuts the skin along every seam
            bm.to_mesh(o.data)
            bm.free()
            weigh(o, weights(o))
        self.joint = {b.name: np.array(TURN @ rig.matrix_world @ b.head_local) for b in rig.data.bones if b.name in BONES}
        drop([rig])
        meshes.sort(key=lambda o: -len(o.data.polygons))
        self.skin = meshes[0]
        # Off with the gym membership: arms, chest, neck and legs lose some girth, and the muscles their edge.
        p, w = coords(self.skin).astype(np.float64), weights(self.skin)
        stay = w[:, [BONES.index(b) for b in ('Head', 'hand_l', 'hand_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r')]].sum(1)
        lean = (1 - np.clip(stay * 1.5, 0, 1))[:, None]
        q = p * (1 - 0.6 * lean) + soften(self.skin, p, 10) * 0.6 * lean
        place(self.skin, q - outward(self.skin) * slim * lean)
        self.eyes = next(o for o in meshes if o.name.startswith('Eyes'))
        self.brows = next(o for o in meshes if o.name.startswith('Eyebrows'))
        p, w = coords(self.skin).astype(np.float64), weights(self.skin)
        self.w = w
        self.tris = np.array([t.vertices[:] for t in (self.skin.data.calc_loop_triangles() or self.skin.data.loop_triangles)])
        self.tree = BVHTree.FromPolygons([tuple(q) for q in p], [tuple(t) for t in self.tris])
        self.points = p
        b = coords(self.brows).astype(np.float64)
        for i, q in enumerate(b):
            hit, normal, *_ = self.tree.find_nearest(Vector(q))
            b[i] = np.array(hit) + np.array(normal) * (0.0012 + 0.5 * max(0, (Vector(q) - hit).dot(normal)))
        for side in (-1, 1): # thinner, and less cross
            on = b[:, 0] * side > 0
            x = np.abs(b[on, 0])
            slope, level = np.polyfit(x, b[on, 2], 1)
            b[on, 2] = level + slope * x.mean() + 0.75 * slope * (x - x.mean()) + 0.66 * (b[on, 2] - level - slope * x)
        place(self.brows, b)
        # Evenly spread points on the skin, and which limb each is on.
        dice = np.random.default_rng(1)
        a, b, c = (p[self.tris[:, i]] for i in range(3))
        area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
        pick = dice.choice(len(area), 90000, p=area / area.sum())
        u, v = dice.random((2, len(pick), 1))
        u, v = np.where(u + v > 1, 1 - u, u), np.where(u + v > 1, 1 - v, v)
        self.cloud = a[pick] + (b - a)[pick] * u + (c - a)[pick] * v
        on = w[self.tris[pick, 0]]
        share = lambda *names: sum(on[:, i] for i, n in enumerate(BONES) if n.startswith(names))
        self.on_trunk = share('pelvis', 'spine', 'clavicle') > 0.5
        self.on_arm = share('upperarm', 'lowerarm') > 0.5
        self.on_leg = share('thigh', 'calf') > 0.5
        self.shoulder, self.elbow, self.wrist = (abs(self.joint[b][0]) for b in ('upperarm_r', 'lowerarm_r', 'hand_r'))
        self.arm_y, self.arm_z = self.joint['upperarm_r'][1:]
        self.knee, self.hip = self.joint['calf_r'][2], self.joint['thigh_r'][2]
        neck = self.joint['neck_01']
        c = self.cloud
        ring = c[(np.hypot(c[:, 0], c[:, 1] - neck[1]) < 0.085) & (c[:, 2] > neck[2] + 0.02) & (c[:, 2] < neck[2] + 0.045)]
        self.throat = np.array([0, (ring[:, 1].min() + ring[:, 1].max()) / 2, neck[2] + 0.012]) # necklines run round this
        low = self.cloud[(np.abs(self.cloud[:, 0]) < 0.012) & (self.cloud[:, 2] > 0.5)]
        self.crotch = low[:, 2].min()

    def neckline(self, wide=0.0, deep=0.0):
        """What a neckline leaves free: a ball round the throat, above a plane that rises to the nape. `deep` lowers it in front.
        Returns the ball's middle and radius, and the plane as (normal, offset)."""
        up = np.array([0, 0.5, 1.0])
        nape = np.array([0, self.throat[1] - 0.06, self.throat[2] + 0.012 - 0.7 * wide])
        return self.throat + np.array([0, 0.55, -0.6]) * deep, 0.076 + wide + 0.5 * deep, (up, up @ nape)

    def past_neck(self, points, wide=0.0, deep=0.0):
        """How far outside the neckline these are."""
        c, r, (up, level) = self.neckline(wide, deep)
        return np.maximum(np.linalg.norm(points - c, axis=-1) - r, (level - points @ up) / 1.12)

    def collar_line(self, turn, wide=0.0, deep=0.0, lift=0.005):
        c, r, (up, level) = self.neckline(wide, deep)
        out = []
        for a in turn:
            for down in np.linspace(-0.9, 1.5, 97): # from above to the first point under the skin
                way = np.array([math.cos(a) * math.cos(down), math.sin(a) * math.cos(down), -math.sin(down)])
                sink = way @ up
                q = Vector(c + way * (min(r, max((level - c @ up) / sink, 0)) if sink < -1e-3 else r))
                hit, normal, *_ = self.tree.find_nearest(q)
                if (q - hit).dot(normal) < 0 and hit.z < self.throat[2] + 0.04:
                    break
            out.append(np.array(hit) + np.array(normal) * lift)
        return np.array(out)

    def trunk(self, legs=False, top=None):
        c = self.cloud
        keep = self.on_trunk | (self.on_leg if legs else self.on_leg & (c[:, 2] > self.crotch - 0.03))
        return Outline(c[keep], 0.02 if legs else self.crotch - 0.05, top or self.arm_z + 0.02, upright=True)

    def leg(self, side):
        c = self.cloud
        return Outline(c[self.on_leg & (c[:, 0] * side > 0) & (c[:, 2] < self.crotch + 0.12)], 0.05, self.crotch + 0.1)

    def arm(self):
        c = self.cloud[self.on_arm]
        return Outline(np.column_stack([c[:, 1:], np.abs(c[:, 0])]), self.shoulder, self.wrist + 0.02)

    def weights_at(self, points):
        """What the nearest skin follows."""
        out = np.zeros((len(points), len(BONES)))
        for i, q in enumerate(points):
            hit, _, face, _ = self.tree.find_nearest(Vector(q))
            t = self.tris[face]
            a, b, c = self.points[t]
            m = np.linalg.lstsq(np.stack([b - a, c - a], 1), np.array(hit) - a, rcond=None)[0]
            out[i] = np.clip([1 - m.sum(), *m], 0, 1) @ self.w[t]
        return out / out.sum(1, keepdims=True)

    def follow(self, o):
        return weigh(o, self.weights_at(coords(o)))

    def piece(self, name, keep, cuts=()):
        """A copy of the skin where `keep(points)`, trimmed by `cuts`: (point, normal, applies(points)); the side of the normal goes."""
        o = copy(self.skin, name)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        mid = np.array([f.calc_center_median() for f in bm.faces])
        ok = keep(mid)
        bmesh.ops.delete(bm, geom=[f for f, k in zip(bm.faces, ok) if not k], context='FACES')
        for point, normal, applies in cuts:
            here = applies(np.array([v.co for v in bm.verts]))
            verts = {v for v, k in zip(bm.verts, here) if k}
            edges = [e for e in bm.edges if all(v in verts for v in e.verts)]
            faces = [f for f in bm.faces if all(v in verts for v in f.verts)]
            bmesh.ops.bisect_plane(bm, geom=[*verts, *edges, *faces], plane_co=point, plane_no=normal, clear_outer=True)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bm.to_mesh(o.data)
        bm.free()
        return o

    def trim(self, o, value):
        """Cut along the line where `value(points)` is nought; the negative side goes."""
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        at = {v: float(x) if abs(x) > 1e-3 else 0.0 for v, x in zip(bm.verts, value(np.array([v.co for v in bm.verts])))}
        line = [v for v, x in at.items() if x == 0]
        for e in list(bm.edges):
            a, b = e.verts
            if at[a] * at[b] < 0:
                _, v = bmesh.utils.edge_split(e, a, at[a] / (at[a] - at[b]))
                at[v] = 0.0
                line.append(v)
        bmesh.ops.connect_verts(bm, verts=line)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if sum(at[v] for v in f.verts) < 0], context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.to_mesh(o.data)
        bm.free()
        return o

    def hide(self, under):
        """Skin nobody sees."""
        cut(self.skin, lambda c: not under(c))


def hem(o, depth=0.007):
    """Turn the rims in, so that cloth has a thickness."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bm.normal_update()
    rims = [e for e in bm.edges if e.is_boundary]
    fresh = bmesh.ops.extrude_edge_only(bm, edges=rims)['geom']
    normal = {}
    for v in {v for e in rims for v in e.verts}:
        normal[tuple(v.co)] = v.normal.copy()
    for v in fresh:
        if isinstance(v, bmesh.types.BMVert):
            v.co -= normal[tuple(v.co)] * depth
    bm.to_mesh(o.data)
    bm.free()
    return o


def grid(name, rows, u=None, closed=False):
    """A cloth through rows of points, with a picture coordinate in metres."""
    rows = np.asarray(rows, np.float64)
    n, m = rows.shape[:2]
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(rows.mean(1), axis=0), axis=1))])
    across = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(rows, axis=1), axis=2).mean(0))])
    points = [tuple(p) for r in rows for p in r]
    faces = [(i * m + j, i * m + j + 1, i * m + m + j + 1, i * m + m + j) for i in range(n - 1) for j in range(m - 1)]
    o = mesh(name, points, faces, [(across[j], run[i]) for i in range(n) for j in range(m)])
    o.data.uv_layers[0].name = 'src'
    return o


def wrap(o):
    """Unfold something that has no picture coordinates yet."""
    only(o)
    layers = o.data.uv_layers
    if not layers:
        layers.new(name='src')
    layers[0].name = 'src'
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.01)
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


def hair(style, book='Hairstyles_Male'):
    path = f'{PEOPLE}/Hairstyles/{book}.blend'
    with bpy.data.libraries.load(path) as (_, into):
        into.objects = [style]
    source = into.objects[0]
    bpy.context.scene.collection.objects.link(source)
    bpy.context.view_layer.update()
    o = bpy.data.objects.new('hair', source.data.copy())
    bpy.context.scene.collection.objects.link(o)
    o.data.transform(TURN @ source.matrix_world)
    drop([source])
    layers = o.data.uv_layers
    while len(layers) > 1:
        layers.remove(layers[-1])
    layers[0].name = 'src'
    for a in [a.name for a in o.data.color_attributes]:
        o.data.color_attributes.remove(o.data.color_attributes[a])
    return rigid(o, 'Head')


# --- Clothes -----------------------------------------------------------------------------------------------------------

def shirt(body, name='shirt', bottom=None, sleeve=None, ease=0.012, hang=0.12, tuck=None, neck=(0.0, 0.0), belly=0.0, cuff=0.012, trim=None):
    """`bottom` is the hem's height, `sleeve` how far out the sleeves reach. `tuck` draws it in towards a belt at that height.
    `neck` is how wide and how deep the neckline is. `belly` is what good food did."""
    j = body.joint
    bottom = body.crotch + 0.02 if bottom is None else bottom
    sleeve = body.shoulder + 0.62 * (body.elbow - body.shoulder) if sleeve is None else sleeve
    base = j['neck_01']

    cuts = [((0, 0, bottom), (0, 0, -1), lambda p: np.abs(p[:, 0]) < body.shoulder + 0.06)]
    cuts += [((s * sleeve, 0, 0), (s, 0, 0), lambda p, s=s: p[:, 0] * s > body.shoulder + 0.02) for s in (-1, 1)]
    o = body.piece(name, lambda c: (c[:, 2] > bottom - 0.05) & (np.abs(c[:, 0]) < sleeve + 0.06) & (c[:, 2] < base[2] + 0.12), cuts)
    body.trim(o, lambda p: np.minimum(body.past_neck(p, *neck), 0.9 * (base[2] + 0.05 - p[:, 2])))
    trunk, arm = body.trunk().hang(hang), body.arm().hang(0.05, up=True)
    p, n = coords(o).astype(np.float64), outward(o)
    even = soften(o, p, 14)
    loose_ = even + n * (np.maximum(((p - even) * n).sum(1), 0) + ease)[:, None]
    x, z = np.abs(p[:, 0]), p[:, 2]
    pit = body.arm_z - 0.055
    give = ease + 0.006 * step(pit, bottom, z)
    if tuck is not None:
        trunk = body.trunk().hang(0.42)
    lump = belly * np.exp(-(((z - j['spine_01'][2] - 0.02) / 0.13) ** 2)) * step(-0.02, 0.12, p[:, 1])
    fall = trunk.push(p, give + lump)
    if tuck is not None: # it bags a little over the belt and goes in
        t = step(tuck - 0.004, tuck + 0.05, z)[:, None]
        fall = fall * t + body.trunk().push(p, np.full(len(p), 0.001)) * (1 - t)
    t = (1 - step(pit - 0.03, pit + 0.06, z)) * (1 - step(body.shoulder - 0.03, body.shoulder + 0.05, x))
    q = loose_ * (1 - t)[:, None] + fall * t[:, None]
    along = np.column_stack([p[:, 1:], x])
    out = arm.push(along, ease + (cuff - ease) * step(body.shoulder + 0.08, sleeve, x) + 0.004)
    s = step(body.shoulder + 0.03, body.shoulder + 0.1, x)[:, None]
    q = q * (1 - s) + np.column_stack([p[:, 0], out[:, 0], out[:, 1]]) * s
    rim = _rim(o)
    q = soften(o, q, 4, rim=rim)
    # The neckline sits on the neck.
    top = rim & (body.past_neck(p, *neck) < 0.004)
    q[top] = p[top] + n[top] * 0.005
    place(o, q)
    if trim:
        trim(o)
    return hem(o)


def _rim(o):
    count = np.zeros(len(o.data.edges), int)
    index = {e.key: e.index for e in o.data.edges}
    for f in o.data.polygons:
        for k in f.edge_keys:
            count[index[k]] += 1
    out = np.zeros(len(o.data.vertices), bool)
    for e in o.data.edges:
        if count[e.index] == 1:
            out[list(e.vertices)] = True
    return out


def trousers(body, name='trousers', waist=None, bottom=0.03, ease=0.009, knee=0.065, foot=0.068, legs_ease=0.01):
    """Straight legs at least `knee` and `foot` in radius."""
    waist = body.joint['spine_01'][2] - 0.02 if waist is None else waist
    o = body.piece(name, lambda c: (c[:, 2] < waist + 0.05) & (c[:, 2] > bottom - 0.05) & (np.abs(c[:, 0]) < 0.4),
                   [((0, 0, waist), (0, 0, 1), lambda p: p[:, 2] > 0), ((0, 0, bottom), (0, 0, -1), lambda p: p[:, 2] > -1)])
    p, n = coords(o).astype(np.float64), outward(o)
    even = soften(o, p, 12)
    loose_ = even + n * (np.maximum(((p - even) * n).sum(1), 0) + ease)[:, None]
    z = p[:, 2]
    top = body.trunk().push(p, ease)
    q = loose_.copy()
    t = step(body.crotch + 0.05, body.crotch + 0.12, z)[:, None]
    q = q * (1 - t) + top * t
    least = np.interp(z, [bottom, body.knee, body.crotch], [foot, knee, 0.0])
    for side in (-1, 1):
        on = p[:, 0] * side > 0
        leg = body.leg(side).hang(0.35).push(p, legs_ease, least)
        leg[:, 0] = np.where(leg[:, 0] * side < 0.004, side * 0.004, leg[:, 0])
        t = (step(body.crotch, body.crotch - 0.09, z) * on)[:, None]
        q = q * (1 - t) + leg * t
    place(o, soften(o, q, 4, rim=_rim(o)))
    return hem(o)


def skirt(body, name='skirt', top=None, bottom=0.06, ease=0.014, hang=0.1, pleats=None, rows=30, around=56, flare=0.0, start=0.003, below=None):
    """Anything that hangs from the waist round both legs. `pleats(turn, down)` adds to the radius. It carries on where the
    garment `below` ends."""
    top = body.joint['spine_01'][2] if top is None else top
    line = body.trunk(legs=True, top=top + 0.03).hang(hang)
    turns = np.linspace(0, math.tau, around + 1) - math.pi / 2 # the seam is at the back
    if below:
        p = coords(below)
        p = p[p[:, 2] < p[:, 2].min() + 0.012]
        rel = p[:, :2] - line.centre(np.array([top]))[0]
        turn, far = np.mod(np.arctan2(rel[:, 1], rel[:, 0]), math.tau), np.hypot(rel[:, 0], rel[:, 1])
        order = np.argsort(turn)
        edge = np.interp(np.mod(turns, math.tau), turn[order], far[order], period=math.tau)
    zs = np.linspace(top, bottom, rows)
    out = []
    for z in zs:
        down = (top - z) / (top - bottom)
        r = line.width(np.full(len(turns), z), turns) + start + (ease - start) * step(-0.05, 0.12, down) + flare * down
        if below:
            r = np.maximum(r, edge - 0.002 - hang * (top - z))
        if pleats:
            r = r + pleats(turns, down)
        c = line.centre(np.array([z]))[0]
        out.append(np.column_stack([c[0] + np.cos(turns) * r, c[1] + np.sin(turns) * r, np.full(len(turns), z)]))
    o = grid(name, out)
    p = coords(o)
    w = np.zeros((len(p), len(BONES)))
    right, low = step(-0.09, 0.09, p[:, 0]), step(body.knee + 0.07, body.knee - 0.07, p[:, 2])
    free = step(body.hip + 0.05, body.hip - 0.16, p[:, 2])
    waist = step(body.hip + 0.02, body.hip + 0.14, p[:, 2])
    w[:, BONES.index('spine_01')], w[:, BONES.index('pelvis')] = waist * (1 - free) * 0.6, (1 - free) * (1 - 0.6 * waist)
    for s, share in (('r', right), ('l', 1 - right)):
        w[:, BONES.index('thigh_' + s)], w[:, BONES.index('calf_' + s)] = free * share * (1 - low), free * share * low
    if below: # moves with that garment where they meet, or a gap would open
        q, theirs = coords(below), weights(below)
        rim = q[:, 2] < q[:, 2].min() + 0.012
        q, theirs = q[rim], theirs[rim]
        near = theirs[np.argmin(((p[:, None] - q[None]) ** 2).sum(2), axis=1)]
        t = step(0.02, 0.16, top - p[:, 2])[:, None]
        w = near * (1 - t) + w * t
    flip(o)
    return weigh(o, w)


def flip(o):
    o.data.flip_normals()
    return o


def collar(body, name='collar', stand=0.03, fold=0.04, opening=0.3, points=0.03):
    """A shirt collar, open in front by `opening` radians on each side."""
    turns = np.linspace(opening, math.tau - opening, 34) + math.pi / 2
    front = np.clip(np.cos(turns - math.pi / 2), 0, 1) ** 4
    foot = body.collar_line(turns, -0.004)
    for _ in range(4):
        foot[1:-1] = (foot[:-2] + 2 * foot[1:-1] + foot[2:]) / 4
    way = np.column_stack([np.cos(turns), np.sin(turns)])
    rows = []
    for lift, wide, tip in ((-0.006, 0, 0), (stand * 0.6, 0.0, 0), (stand, 0.002, 0), (stand * 0.95, 0.007, 0), (stand * 0.4, 0.012, 0.4), (stand - fold, 0.017, 1)):
        p = foot.copy()
        p[:, :2] += way * wide
        p[:, 2] += lift - front * points * tip
        rows.append(p)
    return body.follow(grid(name, rows))


def band(body, name='band', wide=0.02, deep=0.02, high=0.013):
    """The ribbed neckline of a T-shirt."""
    turns = np.linspace(0, math.tau, 41) - math.pi / 2
    rows = [body.collar_line(turns, wide + w, deep, lift) for w, lift in ((0.008, 0.007), (0.004, 0.0105), (-high * 0.5, 0.01), (-high, 0.008), (-high, 0.001))]
    for r in rows:
        for _ in range(2):
            r[1:-1] = (r[:-2] + 2 * r[1:-1] + r[2:]) / 4
    return body.follow(grid(name, rows))


def shoe(body, side, name='shoe', high=0.098, ease=0.006, sole=0.0, length=0.012):
    c = body.cloud
    on = (c[:, 2] < high) & (c[:, 0] * side > 0)
    p = c[on][::3]
    bm = bmesh.new()
    for q in p:
        bm.verts.new(q)
    hull = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.dissolve_limit(bm, angle_limit=0.08, verts=bm.verts, edges=bm.edges)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > 0.03], cuts=2, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    n = outward(o)
    q = soften(o, coords(o), 3) + n * ease
    q[:, 1] = np.where(q[:, 1] > 0.08, q[:, 1] + length, q[:, 1])
    q[:, 2] = np.where(q[:, 2] < 0.02, -sole, q[:, 2])
    place(o, q)
    decimate(o, 420)
    smooth(o, 60)
    return body.follow(wrap(o))


def slipper(body, side, name='slipper', thick=0.016):
    """A rubber sole and the strap between the toes."""
    c = body.cloud
    p = c[(c[:, 2] < 0.05) & (c[:, 0] * side > 0)]
    mid = (p[:, :2].min(0) + p[:, :2].max(0)) / 2
    turns = np.arange(26) / 26 * math.tau
    ways = np.stack([np.cos(turns), np.sin(turns)], 1)
    support = ((p[:, :2] - mid) @ ways.T).max(0) + 0.006
    reach = np.cos(turns[:, None] - turns[None])
    r = np.where(reach > 0.05, support[None] / np.maximum(reach, 0.05), np.inf).min(1)
    edge = mid + ways * r[:, None]
    points = [(*q, z) for z in (0.004, -thick) for q in edge]
    n = len(edge)
    sole = mesh(name, points, [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [((i + 1) % n, i, n + i, n + (i + 1) % n) for i in range(n)])
    toe = Vector((side * 0.078, mid[1] + 0.075, 0.0))
    straps = []
    for e in (-1, 1):
        a = Vector((toe.x + e * 0.045, mid[1] + 0.0, 0.0))
        middle = (toe + a) / 2
        hit = body.tree.ray_cast(Vector((middle.x, middle.y, 0.2)), Vector((0, 0, -1)))[0]
        top = body.tree.ray_cast(Vector((toe.x, toe.y - 0.012, 0.2)), Vector((0, 0, -1)))[0]
        straps.append(tube('strap', [toe, (top or toe) + Vector((0, 0, 0.004)), (hit or middle) + Vector((e * 0.006, 0, 0.005)), a], 0.0055, 5, bend=3))
    o = join([sole, *straps], name)
    return body.follow(wrap(o))


def ribbon(body, name, left, right, out=0.014, over=(), rows=40, across=9, smooth_=6, drop_from=None):
    """Cloth between two edges, each a list of points, laid on the body and the clothes in `over`. Below `drop_from` rows it hangs free."""
    points = [tuple(q) for q in body.points]
    faces = [tuple(t) for t in body.tris]
    for o in over:
        k = len(points)
        points += [tuple(v.co) for v in o.data.vertices]
        faces += [tuple(k + i for i in f.vertices) for f in o.data.polygons]
    tree = BVHTree.FromPolygons(points, faces)

    def spline(p):
        p = np.asarray(p, np.float64)
        t = np.linspace(0, len(p) - 1.0001, rows)
        i, f = t.astype(int), (t % 1)[:, None]
        q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
        a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
        return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)
    a, b = spline(left), spline(right)
    p = np.stack([a + (b - a) * k for k in np.linspace(0, 1, across)], 1)
    o = grid(name, p)
    q = p.reshape(-1, 3)
    for _ in range(3):
        for i, x in enumerate(q):
            if drop_from is not None and i // across >= drop_from:
                hit = tree.ray_cast(Vector((x[0], x[1] - 0.5, x[2])), Vector((0, 1, 0)))[0]
                if hit and x[1] > hit.y - out:
                    q[i, 1] = hit.y - out
                continue
            hit, normal, _, away = tree.find_nearest(Vector(x))
            inside = (Vector(x) - hit).dot(normal) < 0
            if inside or away < out or drop_from is None or i // across < drop_from:
                q[i] = hit + normal * out
        q = soften(o, q, smooth_)
    place(o, q)
    return body.follow(o)


def scarf(body, over, name='scarf', ease=0.013, reach=0.2):
    """Round the head, leaving the face free, and over the shoulders."""
    j, h = body.joint['neck_01'], body.joint['Head']
    o = body.piece(name, lambda c: (c[:, 2] > j[2] - 0.2) & (np.abs(c[:, 0]) < reach + 0.05))
    oval = lambda p: (np.hypot(p[:, 0] / 0.064, (p[:, 2] - h[2] - 0.072) / 0.09) - 1) * 0.07
    body.trim(o, lambda p: np.where(p[:, 1] > h[1] + 0.03, oval(p), 0.05))
    body.trim(o, lambda p: np.minimum(reach - np.hypot(p[:, 0], p[:, 1] * 1.1), p[:, 2] - j[2] + 0.13))
    p, n = coords(o).astype(np.float64), outward(o)
    even = soften(o, p, 30)
    q = even + n * (np.clip(((p - even) * n).sum(1), 0, 0.02) + ease)[:, None]
    # From the chin it falls straight to the chest.
    line = Outline(body.cloud[(np.abs(body.cloud[:, 0]) < 0.16) & (body.cloud[:, 2] > j[2] - 0.16)], j[2] - 0.15, h[2] + 0.2, upright=True).hang(0.05)
    fall = line.push(p, 0.012 + 0.024 * step(j[2] + 0.02, j[2] - 0.08, p[:, 2]))
    t = (step(h[2] + 0.05, h[2] - 0.02, p[:, 2]))[:, None]
    q = q * (1 - t) + fall * t
    q = soften(o, q, 12, rim=_rim(o))
    under = BVHTree.FromPolygons([tuple(v.co) for v in over.data.vertices], [tuple(f.vertices) for f in over.data.polygons])
    for _ in range(3): # clear of the garment `over` which it lies
        for i, x in enumerate(q):
            hit, normal, _, _ = under.find_nearest(Vector(x))
            q[i] += np.array(normal) * max(0, 0.009 - (Vector(x) - hit).dot(normal)) * (x[2] < j[2] + 0.02)
        q = soften(o, q, 2, rim=_rim(o))
    place(o, q)
    return hem(o)


def helmet(body, name='helmet', ease=0.02):
    """Open in front, down over the ears. Returns the shell, its lining, the peak and where its middle is."""
    h = body.joint['Head']
    c = body.cloud[(body.cloud[:, 2] > h[2] + 0.13) & (np.abs(body.cloud[:, 0]) < 0.12)]
    lo, hi = c.min(0), c.max(0)
    mid = (lo + hi) / 2
    mid[2] = h[2] + 0.115
    size = np.array([(hi[0] - lo[0]) / 2 + ease, (hi[1] - lo[1]) / 2 + ease, hi[2] - mid[2] + ease])
    turns = np.linspace(0, math.tau, 57)
    ahead = np.cos(turns - math.pi / 2)
    rim = -0.105 + 0.15 * step(0.3, 0.62, ahead) + 0.012 * step(-0.2, -1, ahead) # brow in front, below the ears elsewhere

    def egg(shrink):
        rows = []
        for k in range(17):
            low = k / 16
            zs = np.sin(math.pi / 2 * (1 - low)) * size[2] * (1 - low) + rim * low
            # Down to the widest part it is an egg, below that it closes in.
            wide = np.sqrt(np.clip(1 - (np.clip(zs, 0, None) / size[2]) ** 2, 0, 1)) * (1 - 9 * np.clip(-zs, 0, None) ** 2)
            rows.append(np.column_stack([mid[0] + np.cos(turns) * (size[0] - shrink) * wide, mid[1] + np.sin(turns) * (size[1] - shrink) * wide, mid[2] + zs - shrink * (1 - low)]))
        return rows
    outer, inner = egg(0), egg(0.017)
    shell = flip(grid(name, outer))
    lining = grid(name + '-lining', [*inner[8:], outer[-1]])
    span = np.linspace(0.62, math.pi - 0.62, 15)
    peak = [np.column_stack([mid[0] + np.cos(span) * (size[0] + d), mid[1] + np.sin(span) * (size[1] + d), np.full(15, mid[2] + 0.052) - d * 0.45]) for d in (-0.012, 0.024)]
    return rigid(shell, 'Head'), rigid(lining, 'Head'), rigid(hem(flip(grid(name + '-peak', peak)), 0.003), 'Head'), mid


def shades(body):
    """Sunglasses."""
    eye = coords(body.eyes)
    lo, hi = eye.min(0), eye.max(0)
    z, y = (lo[2] + hi[2]) / 2 - 0.001, hi[1] + 0.013
    out = []
    turns = np.linspace(0, math.tau, 17)
    for s in (-1, 1):
        rows = []
        for r in (0.02, 0.55, 1):
            a, b = np.cos(turns), np.sin(turns)
            x = 0.0335 * s + s * np.sign(a) * np.abs(a) ** 0.75 * 0.0275 * r
            up = np.sign(b) * np.abs(b) ** 0.8 * 0.0195 * r - 0.0025 * r * (b < 0) * (1 + a)
            rows.append(np.column_stack([x, y - 1.6 * x * x - 0.001 * r, z + up]))
        lens = grid('lens', rows)
        out.append(hem(flip(lens) if s > 0 else lens, 0.003))
        out.append(tube('arm', [(s * 0.06, y - 0.008, z + 0.008), (s * 0.075, y - 0.03, z + 0.009), (s * 0.08, y - 0.095, z + 0.006)], 0.0022, 5, bend=2))
    out.append(tube('bridge', [(-0.01, y, z + 0.006), (0.01, y, z + 0.006)], 0.002, 5, bend=1))
    for o in out:
        rigid(wrap(o), 'Head')
    return join(out, 'shades')


def pack(body, over):
    """A day pack with its straps."""
    j = body.joint['spine_03']
    back = body.tree.ray_cast(Vector((0, -1, j[2] - 0.02)), Vector((0, 1, 0)))[0].y - 0.012
    top = body.joint['neck_01'][2] - 0.02
    main = box('bag', (0.29, 0.14, 0.42), (0, back - 0.075, top - 0.23), 0.055, segments=4)
    pocket = box('pocket', (0.23, 0.06, 0.2), (0, back - 0.155, top - 0.32), 0.028, segments=3)
    out = [main, pocket, tube('loop', [(-0.03, back - 0.03, top - 0.02), (0, back - 0.035, top + 0.025), (0.03, back - 0.03, top - 0.02)], 0.007, 6)]
    for s in (-1, 1):
        a = [(s * 0.1, back - 0.01, top - 0.04), (s * 0.1, back + 0.05, top + 0.06), (s * 0.108, body.arm_y + 0.02, top + 0.055), (s * 0.115, body.arm_y + 0.12, top - 0.04), (s * 0.125, body.arm_y + 0.14, top - 0.17), (s * 0.15, body.arm_y + 0.06, top - 0.33), (s * 0.135, back - 0.02, top - 0.4)]
        wide = 0.024
        out.append(ribbon(body, 'strap', [(x - wide * s, y, z) for x, y, z in a], [(x + wide * s, y, z) for x, y, z in a], 0.007, over=over, rows=30, across=4, smooth_=2))
    hard = np.eye(len(BONES))[BONES.index('spine_03')]
    for o in out:
        if not o.name.startswith('strap'):
            weigh(wrap(o), [hard] * len(o.data.vertices))
    return out
