"""Shared by the Blender scripts in this folder: turns somebody's model into one of ours.

Every vehicle ends up as a .glb with one picture atlas, nose towards +Y here (-Z in the app), metres, wheels on z = 0:
  body, glass, wheel, steer   close-up meshes; `wheel` and `steer` sit at their own pivots
  far                         everything in one coarse opaque mesh
  hub.*, pivot.steer, seat.*  empties: where the wheels, the steering and the people go
The atlas is `base` (colour), `orm` (R how much of the owner's paint shows, G roughness, B metal) and `normal`.
Each vertex carries `_FINISH`: ambient occlusion and what kind of lamp it is, over 8.
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import delaunay_2d_cdt

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
SOURCES = os.path.join(ROOT, 'data/models')
HEAD, TAIL, AMBER, STROBE, STROBE_2 = 1, 2, 3, 4, 5 # the strobes flash in turn


def rgb(hex_):
    return [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def load(uid):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SOURCES, uid + '.glb'))
    fresh = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    meshes = [o for o in fresh if o.type == 'MESH']
    for o in meshes:
        world = o.matrix_world.copy()
        o.parent = None
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(world)
        if world.determinant() < 0:
            o.data.flip_normals()
        o.matrix_world = Matrix()
    for o in fresh:
        if o.type != 'MESH':
            bpy.data.objects.remove(o)
    return meshes


def transform(objects, matrix):
    for o in objects:
        o.data.transform(matrix)
        if matrix.determinant() < 0:
            o.data.flip_normals()


def facing(x, y):
    """Turns a model whose nose points at (x, y) towards +Y."""
    return Matrix.Rotation(math.pi / 2 - math.atan2(y, x), 4, 'Z')


MIRROR = Matrix.Scale(-1, 4, (1, 0, 0)) # to drive on the left


def settle(objects, matrix, wheels=None):
    """Move into place, then centre on the origin with the wheels on the ground."""
    transform(objects, matrix)
    lo, hi = bounds(wheels or objects)
    shift = Matrix.Translation((-(lo[0] + hi[0]) / 2, -(lo[1] + hi[1]) / 2, -lo[2]))
    transform(objects, shift)


def bounds(objects):
    p = np.concatenate([coords(o) for o in objects])
    return p.min(0), p.max(0)


def coords(o):
    p = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('co', p)
    return p.reshape(-1, 3)


def triangles(*objects):
    return sum(len(p.vertices) - 2 for o in objects for p in o.data.polygons)


def only(*objects):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def join(objects, name):
    objects = [o for o in objects if len(o.data.polygons)]
    only(*objects)
    if len(objects) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    assert o.name == name, f'there already is a {name}'
    return o


def copy(o, name):
    twin = o.copy()
    twin.data = o.data.copy()
    twin.name = twin.data.name = name
    bpy.context.scene.collection.objects.link(twin)
    return twin


def loose(o, weld=1e-4):
    """Split into connected pieces."""
    before = set(bpy.data.objects)
    only(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=weld)
    bpy.ops.mesh.separate(type='LOOSE')
    bpy.ops.object.mode_set(mode='OBJECT')
    return [o] + [p for p in bpy.data.objects if p not in before]


def drop(objects):
    for o in objects:
        bpy.data.objects.remove(o)


def cut(o, keep):
    """Drop the faces whose centre does not pass."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context='FACES')
    bm.to_mesh(o.data)
    bm.free()


def decimate(o, target):
    have = triangles(o)
    if have <= target:
        return o
    only(o)
    if o.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(o.data)
    bm.free()
    m = o.modifiers.new('d', 'DECIMATE')
    m.ratio = target / triangles(o)
    m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    return o


def smooth(o, degrees=38):
    only(o)
    if o.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.shade_smooth_by_angle(angle=math.radians(degrees))
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
    return o


def _directions(n, low=-0.25):
    """Evenly spread over the sphere, above a dip of `low`."""
    out = []
    for i in range(n):
        z = 1 - (i + 0.5) / n * (1 - low)
        a = i * math.pi * (3 - math.sqrt(5))
        r = math.sqrt(1 - z * z)
        out.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    return out


def cull_hidden(o, blockers=(), rays=70, low=-0.25):
    """Drop faces that nobody outside can see past the rest of the mesh."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for b in blockers:
        bm.from_mesh(b.data)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    ways = _directions(rays, low)
    hidden = []
    for f in bm.faces:
        c = f.calc_center_median()
        spots = [c] + [c.lerp(v.co, 0.8) for v in f.verts]
        if not any(tree.ray_cast(p + d * 2e-3, d)[0] is None for d in ways for p in spots):
            hidden.append(f)
    bmesh.ops.delete(bm, geom=hidden, context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    return o


# --- Atlas -----------------------------------------------------------------------------------------------------------

def pixels(image):
    """Rows from the bottom up, like texture coordinates; colours as stored in the file."""
    if isinstance(image, str):
        image = bpy.data.images.load(image, check_existing=True)
    w, h = image.size
    p = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(p)
    return p.reshape(h, w, 4)


def image(i):
    """Picture number `i` of the model we loaded."""
    return next(m for m in bpy.data.images if m.name.split('.')[0] == f'Image_{i}')


def decal(name):
    return pixels(os.path.join(SOURCES, 'decals', name + '.png'))


def resize(p, w, h):
    while p.shape[0] >= 2 * h and p.shape[1] >= 2 * w:
        p = (p[::2, ::2] + p[1::2, ::2] + p[::2, 1::2] + p[1::2, 1::2]) / 4
    if p.shape[:2] != (h, w):
        p = p[(np.arange(h) * p.shape[0] // h)[:, None], np.arange(w) * p.shape[1] // w]
    return p


class Sheet:
    def __init__(self, width, height):
        self.w, self.h = width, height
        self.base = np.full((height, width, 3), 0.5, np.float32)
        self.orm = np.tile(np.float32([0, 0.6, 0]), (height, width, 1))
        self.normal = np.tile(np.float32([0.5, 0.5, 1]), (height, width, 1))
        self.bumpy = False
        self.free = [(0, 0, width, height)]
        self.cells = {}
        self.strip = None
        self.lamps = []
        self.heads = []

    def _take(self, w, h):
        """Call for the biggest pictures first."""
        fits = [f for f in self.free if f[2] >= w and f[3] >= h]
        if not fits:
            raise ValueError(f'the atlas is full, no room for {w} x {h}')
        x, y, fw, fh = min(fits, key=lambda f: (f[2] * f[3], f[1], f[0]))
        self.free.remove((x, y, fw, fh))
        if fw - w > fh - h: # split so that the bigger rest stays in one piece
            self.free += [(x + w, y, fw - w, fh), (x, y + h, w, fh - h)]
        else:
            self.free += [(x, y + h, fw, fh - h), (x + w, y, fw - w, h)]
        return x, y

    def flat(self, name, color='#ffffff', rough=0.6, metal=0, paint=0, lamp=0):
        if not self.strip:
            self.strip = [*self._take(64, 64), 64, 0]
        x, y, side, n = self.strip
        cell = 8
        px, py = x + n % (side // cell) * cell, y + n // (side // cell) * cell
        self.strip[3] += 1
        self.base[py:py + cell, px:px + cell] = rgb(color)
        self.orm[py:py + cell, px:px + cell] = (paint, rough, metal)
        self.cells[name] = dict(x=px + cell / 2, y=py + cell / 2, w=0, h=0)
        if lamp:
            self.lamps.append((px, py, px + cell, py + cell, lamp))

    def picture(self, name, base, orm=None, normal=None, size=(512, 512), rough=0.6, metal=0, lamp=0, edit=None):
        """`base`, `orm` and `normal` are arrays or images. `edit` may change full-size copies of the first two."""
        w, h = size
        base = np.array(base if isinstance(base, np.ndarray) else pixels(base))[..., :3]
        if orm is None:
            orm = np.empty_like(base)
            orm[:] = (0, rough, metal)
        else:
            orm = np.array(orm if isinstance(orm, np.ndarray) else pixels(orm))[..., :3]
            orm[..., 0] = 0
        if edit:
            base, orm = edit(base, orm)
        x, y = self._take(w, h)
        self.base[y:y + h, x:x + w] = resize(base, w, h)
        self.orm[y:y + h, x:x + w] = resize(orm, w, h)
        if normal is not None:
            self.bumpy = True
            self.normal[y:y + h, x:x + w] = resize(normal if isinstance(normal, np.ndarray) else pixels(normal)[..., :3], w, h)
        self.cells[name] = dict(x=x, y=y, w=w, h=h)
        if lamp:
            self.lamps.append((x, y, x + w, y + h, lamp))

    def lamp(self, name, u0, u1, v0, v1, lamp):
        """Part of a picture is a lamp."""
        c = self.cells[name]
        self.lamps.append((c['x'] + u0 * c['w'], c['y'] + v0 * c['h'], c['x'] + u1 * c['w'], c['y'] + v1 * c['h'], lamp))

    def basics(self):
        self.flat('paint', '#f7f7f7', 0.24, 0, paint=1)
        self.flat('black', '#121314', 0.5)
        self.flat('trim', '#1c1d1f', 0.62)
        self.flat('rubber', '#101011', 0.9)
        self.flat('alloy', '#b9bdbf', 0.32, 0.85)
        self.flat('steel', '#c9cccf', 0.2, 1)
        self.flat('mirror', '#dfe6ea', 0.03, 1)
        self.flat('glass', '#8fa3a8', 0.04)
        self.flat('dark-glass', '#1b2529', 0.08)
        self.flat('cloth', '#3a3b3e', 0.9)
        self.flat('tail', '#a3120b', 0.2, lamp=TAIL)
        self.flat('amber', '#ff8a1c', 0.25, lamp=AMBER)
        self.flat('bulb', '#fff4dc', 0.1, lamp=HEAD)

    def dress(self, o, cells):
        """`cells` names the cell for every material slot, or one for all, or is a function of the face."""
        me = o.data
        pick = cells if callable(cells) else (lambda f: cells) if isinstance(cells, str) else (lambda f: cells[me.materials[f.material_index].name])
        uv = me.uv_layers.active or me.uv_layers.new()
        for other in [l.name for l in me.uv_layers if l.name != uv.name]:
            me.uv_layers.remove(me.uv_layers[other])
        me.uv_layers[0].name = 'UVMap'
        names = [pick(f) for f in me.polygons]
        uv = me.uv_layers[0]
        flat = np.empty(len(me.loops) * 2, np.float32)
        uv.data.foreach_get('uv', flat)
        flat = flat.reshape(-1, 2)
        for f, name in zip(me.polygons, names):
            c = self.cells[name]
            loops = slice(f.loop_start, f.loop_start + f.loop_total)
            if c['w']:
                u = flat[loops] - np.floor(flat[loops].mean(0))
                inset = 0.5 / np.float32([c['w'], c['h']])
                u = np.clip(u, inset, 1 - inset)
                flat[loops] = u * (c['w'], c['h']) + (c['x'], c['y'])
            else:
                flat[loops] = (c['x'], c['y'])
        uv.data.foreach_set('uv', (flat / (self.w, self.h)).ravel())
        for extra in [a.name for a in me.color_attributes]:
            me.color_attributes.remove(me.color_attributes[extra])
        me.materials.clear()
        me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
        return o

    def stamp(self, o):
        """Write `_FINISH`, once the faces are final. Lamps are cut loose, so they do not bleed into their neighbours."""
        me = o.data
        def lamps():
            flat = np.empty(len(me.loops) * 2, np.float32)
            me.uv_layers[0].data.foreach_get('uv', flat)
            flat = flat.reshape(-1, 2) * (self.w, self.h)
            out = np.zeros(len(me.polygons), np.int32)
            for f in me.polygons:
                p = flat[f.loop_start:f.loop_start + f.loop_total].mean(0)
                lamp = next((lamp for x0, y0, x1, y1, lamp in self.lamps if x0 < p[0] < x1 and y0 < p[1] < y1), 0)
                if lamp == (TAIL if f.center.y > 0 else HEAD): # plain paint from the same corner of the picture
                    lamp = 0
                if f.normal.y > 0.3 and f.center.y > 0 and any(math.hypot(abs(f.center.x) - x, f.center.z - z) < r for x, z, r in self.heads):
                    lamp = HEAD
                out[f.index] = lamp
            return out

        which = lamps()
        if which.any():
            bm = bmesh.new()
            bm.from_mesh(me)
            bm.faces.ensure_lookup_table()
            bmesh.ops.split_edges(bm, edges=[e for e in bm.edges if len({which[f.index] for f in e.link_faces}) > 1])
            bm.to_mesh(me)
            bm.free()
            which = lamps()
        value = np.zeros(len(me.vertices), np.float32)
        for f, lamp in zip(me.polygons, which):
            for i in f.vertices:
                value[i] = lamp / 8
        finish = me.attributes.get('_FINISH') or me.attributes.new('_FINISH', 'FLOAT2', 'POINT')
        finish.data.foreach_set('vector', np.stack([np.ones_like(value), value], 1).ravel())
        return o

    def material(self, name='atlas'):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        surface = nodes['Principled BSDF']

        def picture(kind, array, color):
            image = bpy.data.images.new(f'{name}-{kind}', self.w, self.h, alpha=False)
            image.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
            image.pixels.foreach_set(np.dstack([np.clip(array, 0, 1), np.ones((self.h, self.w), np.float32)]).ravel())
            image.pack()
            node = nodes.new('ShaderNodeTexImage')
            node.image = image
            return node.outputs['Color']

        links.new(picture('base', self.base, True), surface.inputs['Base Color'])
        split = nodes.new('ShaderNodeSeparateColor')
        links.new(picture('orm', self.orm, False), split.inputs[0])
        links.new(split.outputs['Green'], surface.inputs['Roughness'])
        links.new(split.outputs['Blue'], surface.inputs['Metallic'])
        if not self.bumpy:
            return m
        bump = nodes.new('ShaderNodeNormalMap')
        links.new(picture('normal', self.normal, False), bump.inputs['Color'])
        links.new(bump.outputs['Normal'], surface.inputs['Normal'])
        return m


def redness(base):
    return np.clip((base[..., 0] - np.maximum(base[..., 1], base[..., 2]) - 0.1) / 0.25, 0, 1)


def grow(mask, n):
    for _ in range(abs(n)):
        p = np.pad(mask, 1, mode='edge')
        around = [p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]]
        mask = np.max(around, 0) if n > 0 else np.min(around, 0)
    return mask


# --- Modelling ---------------------------------------------------------------------------------------------------------

def mesh(name, points, faces, uv=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in points], [], [tuple(f) for f in faces])
    layer = me.uv_layers.new(name='UVMap')
    if uv is not None:
        for loop in me.loops:
            layer.data[loop.index].uv = uv[loop.vertex_index]
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def tube(name, points, radius, sides=8, closed=False, bend=4, taper=None):
    """A pipe through the points, rounded by a Catmull-Rom spline with `bend` steps per span."""
    p = [Vector(q) for q in points]
    n = len(p)
    path = []
    for i in range(n if closed else n - 1):
        a, b, c, d = (p[(i + k) % n] if closed else p[max(0, min(n - 1, i + k))] for k in (-1, 0, 1, 2))
        for s in range(bend):
            t = s / bend
            path.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed:
        path.append(p[-1])
    points, faces, m = [], [], len(path)
    up = None
    for i, q in enumerate(path):
        way = (path[(i + 1) % m] - path[i - 1] if closed else path[min(m - 1, i + 1)] - path[max(0, i - 1)]).normalized()
        if up is None:
            up = way.orthogonal().normalized()
        up = (up - way * up.dot(way)).normalized()
        side = way.cross(up)
        r = radius * (taper(i / (m - 1)) if taper else 1)
        points += [q + (up * math.cos(k / sides * math.tau) + side * math.sin(k / sides * math.tau)) * r for k in range(sides)]
    for i in range(m if closed else m - 1):
        j = (i + 1) % m
        faces += [(i * sides + k, i * sides + (k + 1) % sides, j * sides + (k + 1) % sides, j * sides + k) for k in range(sides)]
    if not closed:
        faces += [tuple(range(sides))[::-1], tuple(range((m - 1) * sides, m * sides))]
    return mesh(name, points, faces)


def box(name, size, at, bevel=0, turn=(0, 0, 0), segments=2):
    x, y, z = (s / 2 for s in size)
    o = mesh(name, [(i * x, j * y, k * z) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)],
             [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    if bevel:
        only(o)
        m = o.modifiers.new('b', 'BEVEL')
        m.width, m.segments = bevel, segments
        bpy.ops.object.modifier_apply(modifier='b')
    from mathutils import Euler
    o.data.transform(Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4())
    return o


def disc(name, radius, depth, at, axis='Y', sides=24, bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=radius, depth=depth)
    o = bpy.context.object
    o.name = name
    if bevel:
        m = o.modifiers.new('b', 'BEVEL')
        m.width, m.segments, m.limit_method = bevel, 2, 'ANGLE'
        bpy.ops.object.modifier_apply(modifier='b')
    turn = {'X': Matrix.Rotation(math.pi / 2, 4, 'Y'), 'Y': Matrix.Rotation(math.pi / 2, 4, 'X'), 'Z': Matrix()}[axis]
    o.data.transform(Matrix.Translation(at) @ turn)
    return o


def panel(name, width, height, at, facing=(0, 1, 0), up=(0, 0, 1)):
    """A flat picture: its cell fills it, the right way round for somebody it faces."""
    n, u = Vector(facing).normalized(), Vector(up)
    u = (u - n * u.dot(n)).normalized()
    r = u.cross(n)
    c = Vector(at)
    points = [c + r * (width / 2 * i) + u * (height / 2 * j) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return mesh(name, points, [(0, 1, 2, 3)], [(0, 0), (1, 0), (1, 1), (0, 1)])


def drape(name, over, width, height, at, sides=0, out=0.006, grid=8):
    """A picture laid on whatever is in front of it, seen from ahead: a rectangle, or an ellipse with that many `sides`."""
    from mathutils.bvhtree import BVHTree
    bm = bmesh.new()
    for o in over:
        bm.from_mesh(o.data)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    if sides:
        flat = [(0, 0)] + [(math.cos(k / sides * math.tau) * r, math.sin(k / sides * math.tau) * r) for r in (0.5, 1) for k in range(sides)]
        faces = [(0, 1 + k, 1 + (k + 1) % sides) for k in range(sides)] + [(1 + k, 1 + sides + k, 1 + sides + (k + 1) % sides, 1 + (k + 1) % sides) for k in range(sides)]
    else:
        flat = [(i / grid * 2 - 1, j) for i in range(grid + 1) for j in (-1, 0, 1)]
        faces = [(3 * i + j, 3 * i + j + 3, 3 * i + j + 4, 3 * i + j + 1) for i in range(grid) for j in range(2)]
    points = []
    for u, v in flat:
        x, z = at[0] + u * width / 2, at[1] + v * height / 2
        hit = tree.ray_cast(Vector((x, 9, z)), Vector((0, -1, 0)))[0]
        points.append((x, (hit.y if hit else points[-1][1]) + out, z))
    # Facing us, its left is at +x.
    return mesh(name, points, faces, [((1 - u) / 2, (v + 1) / 2) for u, v in flat])


def sheet_of(name, outline, holes, place, spacing, inner=None):
    """Cloth in the plane (u, v), triangulated between the outline and the holes, then laid out by `place`.
    Returns the cloth and one mesh per hole."""
    def dense(loop):
        out = []
        for i, a in enumerate(loop):
            a, b = Vector(a), Vector(loop[(i + 1) % len(loop)])
            n = max(1, round((b - a).length / spacing))
            out += [a.lerp(b, k / n) for k in range(n)]
        return out

    def inside(p, loop):
        hit = False
        for i in range(len(loop)):
            a, b = loop[i], loop[i - 1]
            if (a[1] > p[1]) != (b[1] > p[1]) and p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]:
                hit = not hit
        return hit

    loops = [dense(outline), *map(dense, holes)]
    points, edges = [], []
    for loop in loops:
        n = len(points)
        points += loop
        edges += [(n + i, n + (i + 1) % len(loop)) for i in range(len(loop))]
    lo = [min(p[i] for p in loops[0]) for i in (0, 1)]
    hi = [max(p[i] for p in loops[0]) for i in (0, 1)]
    rim = list(points)
    for i in range(1, int((hi[0] - lo[0]) / spacing)):
        for j in range(1, int((hi[1] - lo[1]) / spacing) + 1):
            p = Vector((lo[0] + i * spacing, lo[1] + j * spacing))
            if inside(p, loops[0]) and min((p - q).length_squared for q in rim) > (0.45 * spacing) ** 2:
                points.append(p)
    points, _, faces, *_ = delaunay_2d_cdt(points, edges, [], 0, 1e-6)
    groups = [[] for _ in loops]
    for f in faces:
        c = sum((points[i] for i in f), Vector((0, 0))) / len(f)
        flat = sum(points[f[i - 1]].cross(points[f[i]]) for i in range(len(f)))
        if abs(flat) < 1e-5 or not inside(c, loops[0]): # slivers along a straight rim are nothing but trouble
            continue
        groups[next((k + 1 for k, h in enumerate(loops[1:]) if inside(c, h)), 0)].append(f)
    laid = [Vector(place(*p)) for p in points]
    out = []
    for k, group in enumerate(groups):
        used = sorted({i for f in group for i in f})
        index = {i: n for n, i in enumerate(used)}
        out.append(mesh(f'{name}.{k}', [laid[i] for i in used], [[index[i] for i in f] for f in group], [tuple(points[i]) for i in used]))
    return out[0], out[1:]


def project(o, faces, place):
    """Lay the chosen faces flat on a picture: `place` turns a point into (u, v)."""
    uv = o.data.uv_layers[0]
    for f in o.data.polygons:
        if faces(f):
            for i in f.loop_indices:
                uv.data[i].uv = place(o.data.vertices[o.data.loops[i].vertex_index].co)


def thicken(o, depth):
    only(o)
    m = o.modifiers.new('s', 'SOLIDIFY')
    m.thickness, m.offset = depth, 0
    bpy.ops.object.modifier_apply(modifier='s')
    return o


def mark(name, at, turn=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location, e.rotation_euler = at, turn
    bpy.context.scene.collection.objects.link(e)
    return e


# --- Finishing ---------------------------------------------------------------------------------------------------------

def shade(objects, reach=0.7, samples=48, low=0.18, floor=True, skin=None):
    """Bake how much sky every vertex sees into `_FINISH`, with the ground in place. `skin` gives the least a point may get."""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.world = scene.world or bpy.data.worlds.new('w')
    scene.world.light_settings.distance = reach
    scene.render.bake.target = 'VERTEX_COLORS'
    floor = box('floor', (30, 30, 0.02), (0, 0, -0.03 if floor else -9))
    for o in objects:
        me = o.data
        c = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT')
        me.color_attributes.active_color = c
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        if not me.materials:
            me.materials.append(bpy.data.materials.get('blank') or bpy.data.materials.new('blank'))
        only(o)
        bpy.ops.object.bake(type='AO')
        p = np.empty(len(me.vertices) * 4, np.float32)
        me.color_attributes['ao'].data.foreach_get('color', p)
        finish = me.attributes['_FINISH']
        q = np.empty(len(me.vertices) * 2, np.float32)
        finish.data.foreach_get('vector', q)
        q[::2] = low + (1 - low) * np.clip(p[::4] * 1.12, 0, 1)
        if skin:
            q[::2] = np.maximum(q[::2], [skin(v.co) for v in me.vertices])
        finish.data.foreach_set('vector', q)
        me.color_attributes.remove(me.color_attributes['ao'])
        me.materials.clear()
    drop([floor])


def at_hub(objects, name='wheel'):
    """Join a wheel and move it to the origin. Returns it and where it was."""
    o = join(objects, name)
    lo, hi = bounds([o])
    at = (lo + hi) / 2
    o.data.transform(Matrix.Translation([-c for c in at]))
    return o, at


def finish(name, sheet, body, glass, wheel, hubs, steer=None, pivot=None, seats=(), budget=(24000, 1600, 1200), far=2600, tinted='glass', reach=0.7, lens=(), inside=(), touch=None, skin=None, heads=()):
    """`hubs` are (x, y, z, steers) for every wheel; the one on the right is modelled, the left one is the same turned round.
    `pivot` is (point, axis) of the steering, `seats` maps names to (point, turn). `budget` is for body, wheel and steering.
    `glass` turns opaque in the coarse model, `lens` and what is `inside` are left out there.
    `touch` repairs a mesh after it lost triangles. `heads` are the (x, z, radius) of headlamps that no picture tells apart."""
    sheet.heads = heads
    # The game turns and hits things about the middle of the vehicle, not of its axles.
    lo, hi = bounds([*body, *(steer or [])])
    middle = Vector((0, -(lo[1] + hi[1]) / 2, 0))
    transform([*body, *glass, *lens, *inside, *(steer or [])], Matrix.Translation(middle))
    hubs = [(x, y + middle.y, z, turns) for x, y, z, turns in hubs]
    pivot = pivot and (Vector(pivot[0]) + middle, pivot[1])
    seats = {k: (Vector(at) + middle, turn) for k, (at, turn) in dict(seats).items()}

    cabin = join([copy(o, 'cabin') for o in inside], 'cabin') if inside else None
    drop(inside)
    body = join(body, 'body')
    outer = copy(body, 'piece')
    if cabin:
        body = join([body, cabin], 'body')
    panes = [sheet.dress(copy(o, 'pane'), tinted) for o in glass]
    glass = join([*glass, *lens], 'glass') if glass or lens else None
    wheel_, _ = at_hub(wheel)
    parts = [o for o in (body, wheel_, steer and join(steer, 'steer')) if o]
    for o, most in zip(parts, budget):
        decimate(o, most)
    for o in parts + ([glass] if glass else []):
        smooth(o)
    if touch:
        touch(body)
    # The coarse one, everything in a piece.
    pieces = [outer, *(copy(o, 'piece') for o in parts[2:])]
    pieces += panes
    for x, y, z, *_ in hubs:
        w = copy(wheel_, 'piece')
        w.data.transform(Matrix.Translation((x, y, z)) @ (Matrix() if x >= -0.01 else Matrix.Rotation(math.pi, 4, 'Z')))
        pieces.append(w)
    coarse = join(pieces, 'far')
    cull_hidden(coarse)
    decimate(coarse, far)
    smooth(coarse, 50)
    if touch:
        touch(coarse)

    shaded = [*parts, *([glass] if glass else []), coarse]
    for o in shaded:
        sheet.stamp(o)
    stand_ins = []
    for x, y, z, *_ in hubs:
        w = copy(wheel_, 'stand-in')
        w.data.transform(Matrix.Translation((x, y, z)))
        stand_ins.append(w)
    coarse.hide_render = wheel_.hide_render = True
    if glass:
        glass.hide_render = True
    shade([o for o in parts if o is not wheel_], reach, skin=skin)
    drop(stand_ins)
    for o in shaded:
        o.hide_render = True
    coarse.hide_render = False
    shade([coarse], reach, skin=skin)
    coarse.hide_render, wheel_.hide_render = True, False
    shade([wheel_], 0.12, floor=False)
    for o in shaded:
        o.hide_render = False

    lit = [f.center.copy() for o in parts + ([glass] if glass else []) for f in o.data.polygons
           if o.data.attributes['_FINISH'].data[f.vertices[0]].vector[1] == HEAD / 8 and f.center.x > -0.01]
    top = max(p.z for p in lit)
    lit = np.array([p for p in lit if p.z > top - 0.2])
    beam = mark('lamp', (lit[:, 0].mean(), lit[:, 1].max(), lit[:, 2].mean()))
    extras = [beam] + [mark(f'hub.{i}{".front" if h[3] else ""}', h[:3]) for i, h in enumerate(hubs)]
    if pivot:
        point, axis = Vector(pivot[0]), Vector(pivot[1]).normalized()
        parts[-1].data.transform(Matrix.Translation(-point))
        parts[-1].location = point
        extras.append(mark('pivot.steer', point, axis.to_track_quat('Z', 'Y').to_euler()))
    extras += [mark('seat.' + k, at, turn) for k, (at, turn) in seats.items()]
    ship(name, sheet, shaded, extras)
    lo, hi = bounds([body])
    print(f'SHIP {name} is {hi[0] - lo[0]:.2f} x {hi[1] - lo[1]:.2f} x {hi[2]:.2f} m, axles', *(f'{h[1]:.2f}' for h in hubs), f'wheels {bounds([wheel_])[1][2]:.3f}, lamps', *(f'{v:.2f}' for v in beam.location))


def ship(name, sheet, meshes, extras=()):
    material = sheet.material()
    for o in meshes:
        o.data.materials.clear()
        o.data.materials.append(material)
    out = os.path.join(SOURCES, 'built', name + '.glb')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    only(*meshes, *extras)
    bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_attributes=True, export_vertex_color='NONE', export_yup=True, export_animations=False)
    print('SHIP', name, ', '.join(f'{o.name} {triangles(o)}' for o in meshes), f'{os.path.getsize(out) / 1e6:.1f} MB')
