"""The last steps for people.py: one picture for the whole person, levels of detail, and the .glb.

`near` and `far` share a 1024 px picture (`base`, its alpha tells how much of the dye shows, from a half to one) and a 512 px
normal map. Vertices carry `_BONES`, four times a bone's number plus 0.99 of its weight, and `_SURFACE`: ambient occlusion,
which dye, roughness.
"""
from dress import *

SIZE = 2048 # painted; it ships at half that
_pictures = {}


def picture(path):
    if path not in _pictures:
        i = bpy.data.images.load(path)
        i.colorspace_settings.name = 'Non-Color' # as stored
        p = np.empty(i.size[0] * i.size[1] * 4, np.float32)
        i.pixels.foreach_get(p)
        _pictures[path] = p.reshape(i.size[1], i.size[0], 4)[..., :3]
    return _pictures[path]


def sample(path, uv):
    a = picture(path)
    h, w = a.shape[:2]
    x, y = np.mod(uv[:, 0], 1) * w - 0.5, np.mod(uv[:, 1], 1) * h - 0.5
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    f, g = (x - i)[:, None], (y - j)[:, None]
    at = lambda u, v: a[v % h, u % w]
    return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g


_table = np.random.default_rng(7).random(4096)


def noise(p, scale=(1, 1, 1), seed=0):
    """Smooth, 0 to 1."""
    q = np.asarray(p) * scale + seed * 17.3
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                k = ((i[:, 0] + dx) * 73856093 ^ (i[:, 1] + dy) * 19349663 ^ (i[:, 2] + dz) * 83492791) & 4095
                out = out + _table[k] * np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]) * np.abs(1 - dz - f[:, 2])
    return out


def ridges(p, scale, seed=0):
    """Creases: sharp crests with soft valleys, -1 to 1."""
    return 1 - 2 * np.abs(2 * noise(p, scale, seed) - 1) ** 0.8


class Spot:
    """Where a painter is asked for colour: positions `p`, normals `n` and the source's picture coordinate `uv`."""
    def __init__(self, p, n, uv):
        self.p, self.n, self.uv = p, n, uv
        self.x, self.y, self.z = p.T

    def flat(self, color):
        return np.tile(np.array(rgb(color)), (len(self.p), 1))


def unfold(o):
    """Pack everything into one square, more room for what gets looked at."""
    me = o.data
    layer = me.uv_layers.new(name='UVMap', do_init=True)
    me.uv_layers.active = layer
    src = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers['src'].data.foreach_get('uv', src)
    layer.data.foreach_set('uv', src)
    only(o)
    bpy.context.scene.tool_settings.use_uv_select_sync = True
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers['UVMap'].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)
    names = [m.name for m in me.materials]
    for f in me.polygons:
        p = PARTS[names[f.material_index]]
        k = p['detail'](f.center) if callable(p['detail']) else p['detail']
        uv[f.loop_start:f.loop_start + f.loop_total] *= k
    me.uv_layers['UVMap'].data.foreach_set('uv', uv.ravel())
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(rotate=False, margin=0.004, margin_method='FRACTION', shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')


def raster(o):
    """For every texel: which part, position, normal and source coordinate."""
    me = o.data
    me.calc_loop_triangles()
    uv, src = (np.empty(len(me.loops) * 2, np.float32) for _ in range(2))
    me.uv_layers['UVMap'].data.foreach_get('uv', uv)
    me.uv_layers['src'].data.foreach_get('uv', src)
    uv, src = uv.reshape(-1, 2) * SIZE - 0.5, src.reshape(-1, 2)
    p, n = coords(o), outward(o)
    vert = np.array([l.vertex_index for l in me.loops])
    which = np.full((SIZE, SIZE), -1, np.int16)
    data = np.zeros((SIZE, SIZE, 8), np.float32)
    for t in me.loop_triangles:
        l = list(t.loops)
        a, b, c = uv[l]
        area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(area) < 1e-6:
            continue
        lo, hi = np.floor(np.minimum(np.minimum(a, b), c) - 0.7).astype(int), np.ceil(np.maximum(np.maximum(a, b), c) + 0.7).astype(int)
        lo, hi = np.maximum(lo, 0), np.minimum(hi, SIZE - 1)
        xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        v = ((xs - a[0]) * (c[1] - a[1]) - (ys - a[1]) * (c[0] - a[0])) / area
        w = ((b[0] - a[0]) * (ys - a[1]) - (b[1] - a[1]) * (xs - a[0])) / area
        u = 1 - v - w
        slack = 0.8 / math.sqrt(abs(area)) # a little over the edge
        ok = (u > -slack) & (v > -slack) & (w > -slack)
        solid = (u >= 0) & (v >= 0) & (w >= 0)
        ok &= solid | (which[ys, xs] < 0)
        if not ok.any():
            continue
        m = np.stack([u[ok], v[ok], w[ok]], 1)
        ys, xs = ys[ok], xs[ok]
        i = vert[l]
        which[ys, xs] = t.material_index
        data[ys, xs] = np.concatenate([m @ p[i], m @ n[i], m @ src[l]], 1)
    return which, data


def spread(images, filled, times=6):
    """Let colours run past the seams."""
    for _ in range(times):
        empty = ~filled
        for shift, axis in ((1, 0), (-1, 0), (1, 1), (-1, 1)):
            from_ = np.roll(filled, shift, axis) & empty & ~filled
            for a in images:
                a[from_] = np.roll(a, shift, axis)[from_]
            filled = filled | from_
    return images


def paint(o):
    which, data = raster(o)
    base, dye = np.full((SIZE, SIZE, 3), 0.3, np.float32), np.zeros((SIZE, SIZE), np.float32)
    height = np.zeros((SIZE, SIZE), np.float32)
    bump = np.zeros((SIZE, SIZE, 3), np.float32)
    bump[..., 2] = 1
    for k, m in enumerate(o.data.materials):
        here = which == k
        if not here.any():
            continue
        d = data[here].astype(np.float64)
        spot = Spot(d[:, :3], d[:, 3:6] / np.maximum(np.linalg.norm(d[:, 3:6], axis=1, keepdims=True), 1e-6), d[:, 6:])
        color, share, h, *own = PARTS[m.name]['paint'](spot)
        base[here], dye[here], height[here] = color, share, h
        if own:
            bump[here] = own[0]
    # Slopes of the height per metre, within one island only.
    p = data[..., :3]
    slope = []
    for axis in (1, 0):
        ahead, behind = np.roll(height, -1, axis), np.roll(height, 1, axis)
        pa, pb = np.roll(p, -1, axis), np.roll(p, 1, axis)
        run = np.linalg.norm(pa - pb, axis=2)
        same = (np.roll(which, -1, axis) == which) & (np.roll(which, 1, axis) == which) & (run < 0.02) & (run > 1e-5) & (which >= 0)
        slope.append(np.where(same, (ahead - behind) / np.maximum(run, 1e-5), 0))
    bump[..., 0] -= np.clip(slope[0], -1.2, 1.2)
    bump[..., 1] -= np.clip(slope[1], -1.2, 1.2)
    bump /= np.linalg.norm(bump, axis=2, keepdims=True)
    # Creases are a little darker.
    soft = height.copy()
    for _ in range(12):
        soft = (np.roll(soft, 4, 0) + np.roll(soft, -4, 0) + np.roll(soft, 4, 1) + np.roll(soft, -4, 1)) / 4
    inside = which >= 0
    base *= np.where(inside, np.clip(1 + (height - soft) * 60, 0.8, 1.08), 1)[..., None]
    spread([base, dye, bump], inside, 10)
    return np.clip(base, 0, 1), dye, bump * 0.5 + 0.5


def bones(o):
    """Pack the four strongest bones and their weights: `bone + 0.005 + 0.98 * weight`, which leaves room for rounding."""
    w = np.zeros((len(o.data.vertices), len(BONES)))
    order = [BONES.index(g.name) for g in o.vertex_groups]
    for v in o.data.vertices:
        for g in v.groups:
            w[v.index, order[g.group]] = g.weight
    top = np.argsort(-w, axis=1)[:, :4]
    share = np.take_along_axis(w, top, 1)
    share /= np.maximum(share.sum(1, keepdims=True), 1e-9)
    a = o.data.attributes.new('_BONES', 'FLOAT_COLOR', 'POINT')
    a.data.foreach_set('color', (top + 0.005 + 0.98 * share).astype(np.float32).ravel())


def finish(name, body, pieces, near=8500, far=1500, floor=0.0, extras=None):
    """`floor` is how thick the soles are."""
    o = join(pieces, 'near')
    for e in range(3):
        used = {f.material_index for f in o.data.polygons}
        gone = [i for i in range(len(o.data.materials)) if i not in used]
        if not gone:
            break
        o.data.materials.pop(index=gone[-1])
    o.data.transform(Matrix.Translation((0, 0, floor)))
    if near < triangles(o):
        decimate(o, near)
    smooth(o, 70)
    unfold(o)
    o.data.transform(Matrix.Translation((0, 0, -floor)))
    base, dye, bump = paint(o)
    o.data.transform(Matrix.Translation((0, 0, floor)))
    names = [m.name for m in o.data.materials]
    surface = np.zeros((len(o.data.vertices), 3), np.float32)
    for f in o.data.polygons:
        p = PARTS[names[f.material_index]]
        for i in f.vertices:
            surface[i] = (1, p['zone'], p['rough'])
    o.data.materials.clear()
    finish_ = o.data.attributes.new('_FINISH', 'FLOAT2', 'POINT')
    finish_.data.foreach_set('vector', np.ones(len(o.data.vertices) * 2, np.float32))
    shade([o], 0.35, low=0.3, samples=64)
    f = np.empty(len(o.data.vertices) * 2, np.float32)
    o.data.attributes['_FINISH'].data.foreach_get('vector', f)
    surface[:, 0] = f[::2]
    o.data.attributes.remove(o.data.attributes['_FINISH'])
    o.data.uv_layers.remove(o.data.uv_layers['src'])
    a = o.data.attributes.new('_SURFACE', 'FLOAT_VECTOR', 'POINT')
    a.data.foreach_set('vector', surface.ravel())
    coarse = copy(o, 'far')
    decimate(coarse, far)
    smooth(coarse, 80)
    # Which dye must stay a whole number.
    s = np.empty(len(coarse.data.vertices) * 3, np.float32)
    coarse.data.attributes['_SURFACE'].data.foreach_get('vector', s)
    s = s.reshape(-1, 3)
    s[:, 1] = np.round(s[:, 1])
    coarse.data.attributes['_SURFACE'].data.foreach_set('vector', s.ravel())

    m = bpy.data.materials.new('person')
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links

    def image(kind, array, size, color):
        i = bpy.data.images.new(kind, SIZE, SIZE, alpha=array.shape[2] == 4)
        i.colorspace_settings.name = 'sRGB' if color else 'Non-Color'
        i.alpha_mode = 'CHANNEL_PACKED'
        full = array if array.shape[2] == 4 else np.dstack([array, np.ones((SIZE, SIZE), np.float32)])
        i.pixels.foreach_set(full.astype(np.float32).ravel())
        i.scale(size, size)
        i.pack()
        node = nodes.new('ShaderNodeTexImage')
        node.image = i
        return node
    top = image('base', np.dstack([base, 0.5 + 0.5 * dye]), SIZE // 2, True)
    links.new(top.outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])
    links.new(top.outputs['Alpha'], nodes['Principled BSDF'].inputs['Alpha'])
    tilt = nodes.new('ShaderNodeNormalMap')
    links.new(image('normal', bump, SIZE // 4, False).outputs['Color'], tilt.inputs['Color'])
    links.new(tilt.outputs['Normal'], nodes['Principled BSDF'].inputs['Normal'])
    out = os.path.join(SOURCES, 'built', name + '.glb')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    for x in (o, coarse):
        bones(x)
        x.vertex_groups.clear()
        x.data.materials.append(m)
    only(o, coarse)
    bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_attributes=True, export_vertex_color='NONE', export_yup=True, export_animations=False, export_normals=True)
    lo, hi = bounds([o])
    print(f'SHIP {name} near {triangles(o)}, far {triangles(coarse)}, {hi[2]:.2f} m tall, {os.path.getsize(out) / 1e6:.1f} MB')
