/**
 * Jami Ul-Alfar, the Red Mosque of Pettah, modelled after photographs on its mapped footprint: the two storeys of 1909 on
 * 2nd Cross Street with a clock tower between two minarets, and the six-storey wing that has wrapped around them since.
 *
 * Every wall is drawn in its own frame: x runs along the wall (rightwards seen from the street), y is up and z = 0 is the
 * footprint line with the street on the positive side.
 */
import { BufferAttribute, BufferGeometry, Matrix4, Path, PlaneGeometry, Shape, ShapeGeometry, ShapeUtils, TorusGeometry, Vector2 } from 'three'
import { Model, type BrickMap, type Finish } from './model'

type P2 = [number, number]
type P3 = [number, number, number]
type Pattern = NonNullable<Finish['brick']>['pattern']
type Kind = 'round' | 'ogee' | 'foil'

const TAU = Math.PI * 2, GROUND = 0.12
const RED: Finish = { color: '#8a2428', rough: 0.7 }, DARK: Finish = { color: '#671a1e', rough: 0.72 }, CREAM: Finish = { color: '#e8ddcf', rough: 0.74 }
const GLASS: Finish = { color: '#1c2429', rough: 0.14, metal: 0.35 }, LIT: Finish = { color: '#6a3d1b', rough: 0.25, glow: 3 }, SHADE: Finish = { color: '#33201d', rough: 0.9 }
const ROOF: Finish = { color: '#b7aea0', rough: 0.92 }, GILT: Finish = { color: '#e0ad42', rough: 0.3, metal: 0.8 }
const brick = (pattern: Pattern, map?: BrickMap): Finish => ({ color: '#ffffff', rough: 0.72, brick: { pattern, map } })
/** `pairs` red and white pairs around the axis. */
const around = (pattern: Pattern, pairs: number, course = 0.2) => brick(pattern, (p, _, uv) => [uv.x * pairs, p.y / course])
const place = (x: number, y: number, z: number, turn = 0) => new Matrix4().makeRotationY(turn).setPosition(x, y, z)

/** Solid of revolution from [radius, height] rows; `flat` keeps the facets of an octagon, `lobes` scallops it like a pomegranate. */
function turned(rows: P2[], sides: number, { flat = false, phase = 0, lobes = 0 } = {}) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], n = sides + 1
  let run = 0
  rows.forEach(([r, y], i) => {
    if (i) run += Math.hypot(r - rows[i - 1][0], y - rows[i - 1][1])
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * TAU + phase, q = r * (lobes ? 0.955 + 0.045 * Math.abs(Math.sin((a * lobes) / 2)) ** 0.7 : 1)
      pos.push(Math.sin(a) * q, y, Math.cos(a) * q)
      uv.push(k / sides, run)
    }
  })
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < sides; k++) {
    const a = i * n + k
    idx.push(a, a + 1, a + n, a + n, a + 1, a + n + 1)
  }
  const shape = new BufferGeometry()
  shape.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  shape.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  shape.setIndex(idx)
  const g = flat ? shape.toNonIndexed() : shape
  g.computeVertexNormals()
  if (!flat) for (let i = 0; i < rows.length; i++) { // no seam where the ring closes
    const a = i * n, b = a + sides, d = g.attributes.normal
    const mean = [d.getX(a) + d.getX(b), d.getY(a) + d.getY(b), d.getZ(a) + d.getZ(b)], l = Math.hypot(...mean) || 1
    for (const k of [a, b]) d.setXYZ(k, mean[0] / l, mean[1] / l, mean[2] / l)
  }
  return g
}

/** Arch from the left springing over the crown to the right one, around x = 0. */
function arch(w: number, spring: number, kind: Kind, grow = 0): P2[] {
  const h = w / 2 + grow, bits = kind === 'foil' ? 28 : w < 1.2 ? 8 : 12
  return Array.from({ length: bits + 1 }, (_, i) => {
    const a = Math.PI * (1 - i / bits), c = Math.cos(a), s = Math.sin(a)
    if (kind === 'ogee') return [c * h, spring + h * (s * 0.92 + 0.5 * Math.max(0, 1 - Math.abs(c) / 0.42) ** 2)]
    const r = kind === 'foil' && !grow ? h * (0.86 + 0.14 * Math.abs(Math.sin(a * 3.5)) ** 0.6) : h
    return [c * r, spring + s * r]
  })
}

interface Opening { x: number; w: number; sill: number; spring: number; kind?: Kind; depth?: number; back?: Finish; bars?: number; band?: number }
const outline = ({ x, w, sill, spring, kind = 'ogee' }: Opening): P2[] => [[x - w / 2, sill], ...arch(w, spring, kind).map(([u, v]): P2 => [x + u, v]), [x + w / 2, sill]]

/** A wall panel at depth z with real openings: reveal, glass, bars and a banded arch around each. */
function wall(m: Model, [x0, x1]: P2, [y0, y1]: P2, z: number, f: Finish, openings: Opening[] = []) {
  const shape = new Shape([new Vector2(x0, y0), new Vector2(x1, y0), new Vector2(x1, y1), new Vector2(x0, y1)])
  for (const o of openings) shape.holes.push(new Path(outline(o).map((p) => new Vector2(...p))))
  m.add(new ShapeGeometry(shape), f, [0, 0, z])
  for (const o of openings) {
    const { x, w, sill, spring, kind = 'ogee', depth = 0.35, back = GLASS, bars = 1, band = 0.26 } = o
    const edge = outline(o), at = (d: number) => edge.map(([u, v]): P3 => [u, v, z + d])
    m.loft([at(-depth), at(0)], brick('stripe'), { closed: false, caps: false, smooth: false })
    m.add(new ShapeGeometry(new Shape(edge.map((p) => new Vector2(...p)))), back, [0, 0, z - depth])
    for (let k = 1; k <= bars; k++) pane(m, 0.07, [sill, spring + w * 0.4], x - w / 2 + (k * w) / (bars + 1), z - depth + 0.04, CREAM)
    if (bars) pane(m, w, [spring - 0.04, spring + 0.04], x, z - depth + 0.04, CREAM)
    if (band > 0.2) m.box([w + band * 2.4, 0.16, 0.24], [x, sill - 0.08, z + 0.1], CREAM)
    voussoirs(m, x, z, w, spring, kind, band)
  }
}

/** Upright rectangle that faces the street. */
const pane = (m: Model, w: number, [y0, y1]: P2, x: number, z: number, f: Finish) => m.add(new PlaneGeometry(w, y1 - y0), f, [x, (y0 + y1) / 2, z])

/** Red and white stones that fan out around an arch, standing slightly proud of the wall. */
function voussoirs(m: Model, x: number, z: number, w: number, spring: number, kind: Kind, band: number) {
  const inner = arch(w, spring, kind === 'foil' ? 'round' : kind, 0.01), outer = arch(w, spring, kind === 'foil' ? 'round' : kind, band)
  const n = inner.length, pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (const [row, d] of [[inner, 0.09], [outer, 0.09], [outer, 0]] as const) row.forEach(([u, v], k) => { pos.push(x + u, v, z + d); uv.push(k / (n - 1), 0) })
  for (let i = 0; i < (band > 0.25 ? 2 : 1); i++) for (let k = 0; k + 1 < n; k++) { const a = i * n + k; idx.push(a, a + 1, a + n, a + n, a + 1, a + n + 1) }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(idx)
  const faced = g.toNonIndexed(), stones = Math.max(9, Math.round((spring ? w : 1) * 5) | 1)
  faced.computeVertexNormals()
  m.add(faced, brick('stripe', (_, __, t) => [0, t.x * stones]))
}

/** Column with a spiral of painted brick, a base and a flaring capital. */
function column(m: Model, x: number, z: number, y0: number, y1: number, r: number, f = around('spiral', 2)) {
  m.cylinder(r * 1.2, r * 1.45, 0.42, [x, y0 + 0.21, z], RED, [0, 0, 0], 8, true)
  m.cylinder(r, r, y1 - y0 - 1.1, [x, (y0 + 0.42 + y1 - 0.68) / 2, z], f, [0, 0, 0], 10, true)
  m.cylinder(r * 1.75, r * 1.02, 0.48, [x, y1 - 0.44, z], DARK, [0, 0, 0], 8, true)
  m.box([r * 3.5, 0.2, r * 3.5], [x, y1 - 0.1, z], CREAM)
}

/** Projecting cornice on a row of brackets; z is the wall it hangs on. */
function cornice(m: Model, [x0, x1]: P2, y: number, z: number, out: number, brackets = true) {
  const w = x1 - x0, x = (x0 + x1) / 2
  m.box([w + out * 0.7, 0.22, out * 0.7], [x, y + 0.11, z + out * 0.35], CREAM)
  if (!brackets) m.box([w, 0.3, out * 0.7], [x, y + 0.36, z + out * 0.35], brick('stripe', (p, n) => [0, (Math.abs(n.x) > 0.7 ? p.z : p.x) / 0.3]))
  else { const n = Math.max(2, Math.round(w / 0.7)); for (let i = 0; i <= n; i++) m.box([0.2, 0.3, out * 0.75], [x0 + (i / n) * w, y + 0.36, z + out * 0.375], DARK) }
  m.box([w + out * 1.8, 0.2, out], [x, y + 0.6, z + out * 0.5], RED)
  m.box([w + out * 2, 0.08, out * 1.08], [x, y + 0.74, z + out * 0.54], CREAM)
}

function balustrade(m: Model, [x0, x1]: P2, y: number, z: number) {
  const w = x1 - x0, x = (x0 + x1) / 2
  m.box([w, 0.14, 0.3], [x, y + 0.07, z], RED).box([w, 0.16, 0.34], [x, y + 0.92, z], RED)
  m.box([w, 0.72, 0.14], [x, y + 0.48, z], brick('stripe', (p, n) => [0, (Math.abs(n.x) > 0.7 ? p.z : p.x) / 0.16]))
}

/** Crescent on a ball, at the very top of things. */
function finial(m: Model, x: number, y: number, z: number, s: number) {
  m.cylinder(0.02 * s, 0.09 * s, 0.6 * s, [x, y + 0.3 * s, z], GILT, [0, 0, 0], 4, true)
  if (s > 0.8) m.ball(0.13 * s, [x, y + 0.34 * s, z], CREAM, [1, 1, 1], 6)
  m.add(new TorusGeometry(0.17 * s, 0.035 * s, 3, 5, Math.PI * 1.35), GILT, [x, y + 0.74 * s, z], [0, 0, Math.PI * 0.82])
}

/** One of the forty-nine little minarets along the parapets. */
function pinnacle(m: Model, x: number, y: number, z: number, s = 1) {
  m.box([0.72 * s, 0.4 * s, 0.72 * s], [x, y + 0.2 * s, z], RED)
  m.cylinder(0.25 * s, 0.3 * s, 1.3 * s, [x, y + 1.05 * s, z], around('stripe', 1, 0.22 * s), [0, 0, 0], 7, true)
  m.cylinder(0.42 * s, 0.26 * s, 0.22 * s, [x, y + 1.8 * s, z], CREAM, [0, 0, 0], 7)
  m.add(turned([[0.3, 0], [0.43, 0.2], [0.4, 0.45], [0.2, 0.72], [0.06, 0.95]].map(([r, h]): P2 => [r * s, h * s]), 7), RED, [x, y + 1.9 * s, z])
  finial(m, x, y + 2.75 * s, z, 0.7 * s)
}

/** The pomegranate: white scales on red between eight ribs, drawn in at the neck and opening into a crown. Returns its height. */
function pomegranate(m: Model, x: number, y: number, z: number, r: number) {
  const skin: P2[] = [[0.86, 0], [0.95, 0.16], [1, 0.38], [0.985, 0.6], [0.91, 0.82], [0.76, 1.02], [0.55, 1.18], [0.34, 1.3], [0.2, 1.42], [0.155, 1.56]].map(([a, b]) => [a * r, b * r])
  m.cylinder(r * 0.98, r * 1.04, r * 0.1, [x, y - r * 0.02, z], CREAM, [0, 0, 0], 24)
  m.add(turned(skin, r > 2 ? 32 : 24, { lobes: 8 }), brick('scales', (_, __, uv) => [uv.x * (r > 2 ? 40 : 24), uv.y / (r > 2 ? 0.13 * r : 0.2 * r)]), [x, y, z])
  if (r > 2) for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU
    m.tube(skin.map(([q, h]): P3 => [x + Math.sin(a) * q * 0.975, y + h, z + Math.cos(a) * q * 0.975]), r * 0.035, RED, 4, 10)
  }
  // The crown that a pomegranate keeps from its flower.
  const neck = y + r * 1.5
  m.add(turned([[0.15, 0], [0.2, 0.08], [0.16, 0.2], [0.3, 0.42]].map(([a, b]): P2 => [a * r, b * r]), 12), brick('drops', (_, __, uv) => [uv.x * 8, uv.y / (0.5 * r)]), [x, neck, z])
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU, at = (q: number, h: number, s: number): P3 => [x + Math.sin(a + s) * q * r, neck + h * r, z + Math.cos(a + s) * q * r]
    for (const flip of [1, -1]) m.loft([[at(0.2, 0.24, 0.3 * flip), at(0.2, 0.24, -0.3 * flip)], [at(0.34, 0.46, 0.22 * flip), at(0.34, 0.46, -0.22 * flip)], [at(0.42, 0.6, 0.02 * flip), at(0.42, 0.6, -0.02 * flip)]], CREAM, { closed: false, caps: false })
  }
  m.cylinder(r * 0.05, r * 0.16, r * 0.5, [x, neck + r * 0.45, z], RED, [0, 0, 0], 8)
  finial(m, x, neck + r * 0.62, z, r * 0.42)
  return r * 2.5
}

/** Slim minaret: striped shaft, a lantern of dark slots, a bulb with white drops and a pointed cap. */
function minaret(m: Model, x: number, y: number, z: number, h: number, r: number) {
  const EIGHT = { flat: true, phase: Math.PI / 8 }, up = (rows: P2[], f: Finish, at: number) => m.add(turned(rows, 8, EIGHT), f, [x, at, z])
  up([[r * 1.35, 0], [r * 1.35, 0.35], [r * 1.05, 0.6]], RED, y)
  up([[r, 0], [r * 0.94, h]], brick('stripe', (p) => [0, p.y / 0.42]), y + 0.6)
  let at = y + 0.6 + h
  up([[r * 0.94, 0], [r * 1.3, 0.35], [r * 1.36, 0.36], [r * 1.36, 0.6], [r * 0.9, 0.62]], RED, at)
  at += 0.62
  up([[r * 0.92, 0], [r * 0.92, 1.5]], CREAM, at)
  for (let i = 0; i < 8; i++) m.inside(place(x, at, z, (i / 8) * TAU), () => {
    const face = r * 0.92 * Math.cos(Math.PI / 8)
    m.box([r * 0.34, 1.0, 0.06], [0, 0.78, face], SHADE).cylinder(r * 0.17, r * 0.17, 0.06, [0, 1.28, face], SHADE, [Math.PI / 2, 0, 0], 8)
  })
  at += 1.5
  up([[r * 0.92, 0], [r * 1.5, 0.42], [r * 1.54, 0.44], [r * 1.54, 0.62], [r * 1, 0.8]], RED, at)
  at += 0.72
  m.add(turned([[0.92, 0], [1.22, 0.3], [1.34, 0.72], [1.22, 1.14], [0.9, 1.45], [0.66, 1.58]].map(([a, b]): P2 => [a * r, b * r]), 24, { lobes: 8 }), brick('drops', (_, __, uv) => [uv.x * 12, uv.y / (1.75 * r)]), [x, at, z])
  at += r * 1.56
  m.cylinder(r * 0.86, r * 0.7, 0.16, [x, at + 0.05, z], CREAM, [0, 0, 0], 12)
  m.cylinder(0.03, r * 0.72, r * 1.7, [x, at + 0.1 + r * 0.85, z], RED, [0, 0, 0], 12)
  finial(m, x, at + r * 1.72, z, r * 0.7)
}

function clock(m: Model, y: number, z: number, r: number) {
  const flat: P3 = [Math.PI / 2, 0, 0]
  m.cylinder(r * 1.22, r * 1.3, 0.12, [0, y, z + 0.05], RED, flat, 20).cylinder(r, r, 0.06, [0, y, z + 0.13], CREAM, flat, 20)
  for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; m.box([0.05, i % 3 ? 0.1 : 0.17, 0.03], [Math.sin(a) * r * 0.82, y + Math.cos(a) * r * 0.82, z + 0.17], DARK, [0, 0, -a]) }
  for (const [a, l, w] of [[-0.98, 0.5, 0.085], [1.05, 0.74, 0.06]]) m.box([w, l * r, 0.03], [Math.sin(a) * l * r * 0.45, y + Math.cos(a) * l * r * 0.45, z + 0.19], SHADE, [0, 0, -a])
}

/** Flat slab over an outline given as in the footprint. */
function deck(m: Model, outline: P2[], y: number, f: Finish) {
  const pos = ShapeUtils.triangulateShape(outline.map((p) => new Vector2(...p)), []).flatMap(([a, b, c]) => {
    const [p, q, r] = [outline[a], outline[b], outline[c]], up = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0
    return (up ? [p, q, r] : [p, r, q]).flatMap(([x, z]) => [x, y, z])
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.computeVertexNormals()
  m.add(g, f)
}

// Heights of the old house and of the wing behind it.
const FIRST = 5.6, EAVES = 11.4, OLD = 21.6, DEEP = 15, STOREY = 3.6, FLOORS = 6, TOP = GROUND + FLOORS * STOREY

/** One bay of the old house: an arched door below, an arched window above, panels of pattern in between. */
function oldBay(m: Model, x: number, w: number, z: number, upper: Pattern = 'jagged') {
  const span: P2 = [x - w / 2, x + w / 2]
  m.box([w, 0.85, 0.3], [x, GROUND + 0.42, z + 0.12], brick('stripe'))
  wall(m, span, [GROUND, FIRST], z, brick('spiral'), [{ x, w: Math.min(2.5, w - 1.3), sill: GROUND + 0.9, spring: 3.1, kind: 'foil', depth: 0.6, back: LIT, bars: 3, band: 0.42 }])
  wall(m, span, [FIRST, EAVES], z, brick(upper), [{ x, w: 1.55, sill: 7.25, spring: 9.2, depth: 0.45, bars: 1, band: 0.34 }])
  m.box([w, 0.5, 0.1], [x, 6.65, z + 0.05], brick('checker', (p) => [p.x / 0.6, p.y / 0.25]))
}

/** Porch on paired columns through both storeys, which carries one of the two street minarets. */
function porch(m: Model, x: number, w: number, z: number, front: number, h: number) {
  for (const [y0, y1, spring] of [[GROUND, FIRST, 3.3], [FIRST + 0.85, EAVES, 9.3]]) {
    m.box([w - 0.3, y1 - y0, front - z - 1.2], [x, (y0 + y1) / 2, (front + z) / 2 - 0.6], brick('jagged'))
    wall(m, [x - w / 2 + 0.15, x + w / 2 - 0.15], [y0, y1], front - 0.68, brick('stripe'), [{ x, w: 1.35, sill: y0 + 0.6, spring, kind: 'round', depth: 0.4, band: 0.3 }])
    for (const s of [-1, 1]) m.box([0.16, y1 - y0, 0.56], [x + s * (w / 2 - 0.23), (y0 + y1) / 2, front - 0.96], brick('stripe'))
    for (const s of [-1, 1]) for (const k of [0.34, 1.02]) column(m, x + s * (w / 2 - k), front - 0.32, y0, y1, 0.24)
  }
  for (const y of [FIRST, EAVES]) {
    m.box([w, 0.8, front - z], [x, y + 0.42, (front + z) / 2], RED)
    cornice(m, [x - w / 2, x + w / 2], y, front - 0.05, 0.42)
  }
  // Rounded gable with a fan inside, in front of the shaft.
  m.cylinder(w * 0.42, w * 0.42, 0.5, [x, EAVES + 0.8, front - 0.4], RED, [Math.PI / 2, 0, 0], 24)
  m.cylinder(w * 0.34, w * 0.34, 0.06, [x, EAVES + 0.8, front - 0.13], brick('checker', (p) => [p.x / 0.44, p.y / 0.2]), [Math.PI / 2, 0, 0], 24)
  for (const s of [-1, 1]) pinnacle(m, x + s * (w / 2 - 0.28), EAVES + 0.8, front - 0.35, 0.72)
  minaret(m, x, EAVES + 0.8, front - 1.9, h, 1.12)
}

/** The octagonal clock tower at the centre of the front. */
function clockTower(m: Model, x: number, z: number) {
  const R = 2.95, EIGHT = { flat: true, phase: Math.PI / 8 }, face = R * Math.cos(Math.PI / 8), side = R * Math.sin(Math.PI / 8)
  const ring = (rows: P2[], f: Finish, y: number) => m.add(turned(rows, 8, EIGHT), f, [x, y, z])
  const collar = (y: number, out: number) => ring([[R, -0.1], [R + out * 0.5, 0.2], [R + out, 0.42], [R + out, 0.62], [R + out * 1.08, 0.64], [R + out * 1.08, 0.74], [R - 0.1, 0.8]], RED, y)
  for (const k of [-3, -2, -1, 0, 1, 2, 3, 4]) m.inside(place(x, 0, z, (k / 4) * Math.PI), () => {
    const span: P2 = [-side, side], low = Math.abs(k) <= 2
    if (low) {
      wall(m, span, [GROUND, FIRST], face, brick(k ? 'spiral' : 'stripe'), [{ x: 0, w: k ? 1.05 : 1.5, sill: k ? 1.5 : GROUND + 0.3, spring: 3.4, kind: 'round', depth: 0.4, back: k ? GLASS : LIT, bars: 1, band: 0.3 }])
      wall(m, span, [FIRST, EAVES + 0.8], face, brick(k % 2 ? 'checker' : 'jagged'), [{ x: 0, w: 1.0, sill: 7.3, spring: 9.3, depth: 0.35, bars: 1, band: 0.3 }])
    }
    // Clocks look down the street, slits light the stair in between.
    if (k % 2) wall(m, span, [EAVES, 18.1], face, brick('stripe', (p) => [0, p.y / 0.42]), [{ x: 0, w: 0.75, sill: 13.6, spring: 16, kind: 'round', depth: 0.3, back: SHADE, bars: 0, band: 0.24 }])
    else {
      wall(m, span, [EAVES, 18.1], face, brick('checker', (p) => [p.x / 0.5, p.y / 0.24]))
      m.box([1.7, 0.16, 0.1], [0, 14.6, face], RED)
      clock(m, 16.05, face, 0.72)
    }
    for (const s of [-1, 1]) m.box([0.2, 18.1 - (low ? GROUND : EAVES), 0.2], [s * side, (18.1 + (low ? GROUND : EAVES)) / 2, face - 0.04], CREAM)
  })
  collar(FIRST, 0.42)
  collar(EAVES + 0.3, 0.45)
  ring([[R, 0], [R + 0.1, 0.05], [R + 0.35, 0.5], [R + 0.8, 0.9], [R + 0.8, 1.15], [R + 0.9, 1.17], [R + 0.9, 1.3], [R - 0.3, 1.45]], RED, 17.7)
  for (let i = 0; i < 24; i++) { const a = ((i + 0.5) / 24) * TAU; m.box([0.24, 0.42, 0.24], [x + Math.sin(a) * (R + 0.2), 18.1, z + Math.cos(a) * (R + 0.2)], CREAM, [0, a, 0]) }
  pomegranate(m, x, 19.25, z, 2.75)
}

/** Six storeys of the new wing along one side. `from` skips floors that are buried in the neighbours. */
function wing(m: Model, length: number, { from = 0, y0 = GROUND, arcade = false, pairs = true } = {}) {
  const z = -0.55, n = Math.max(1, Math.round(length / 3.9)), w = length / n, order: Pattern[] = ['stripe', 'jagged', 'checker', 'spiral', 'checker', 'jagged']
  const strip = (y: number, h: number, d: number, f: Finish) => m.box([length, h, d], [length / 2, y + h / 2, z + d / 2], f)
  if (from) m.box([length, GROUND + from * STOREY - y0, 0.2], [length / 2, (GROUND + from * STOREY + y0) / 2, z - 0.1], brick('stripe'))
  for (let f = from; f < FLOORS; f++) {
    const y = GROUND + f * STOREY, open = f === 0 && arcade, high = y + STOREY, bays = Array.from({ length: n }, (_, i) => (i + 0.5) * w)
    if (open) {
      wall(m, [0, length], [y, high], z, brick('stripe'), bays.map((x, i): Opening => ({ x, w: w - 1.15, sill: y + 0.22, spring: y + 1.9, kind: 'foil', depth: 1.5, back: i % 3 === 1 ? LIT : SHADE, bars: i % 3 === 1 ? 2 : 0, band: 0.36 })))
      for (let i = 0; i <= n; i++) for (const s of i === 0 ? [1] : i === n ? [-1] : [-1, 1]) column(m, i * w + s * 0.3, z + 0.22, y, y + 2.35, 0.2, around('stripe', 1, 0.24))
    } else {
      // Arches below a frieze, on a sill that runs through.
      const paired = pairs && w > 3.2
      wall(m, [0, length], [y, high], z, brick('stripe'), bays.flatMap((x, i) => (paired ? [-0.72, 0.72] : [0]).map((d): Opening => ({
        x: x + d, w: paired ? 1.12 : 1.5, sill: y + 0.95, spring: y + 2.3, kind: f % 2 ? 'ogee' : 'round', depth: 0.3, back: (i * 7 + f * 3) % 11 === 0 ? LIT : GLASS, bars: 1, band: 0.2 }))))
      m.box([length, 0.62, 0.08], [length / 2, y + 0.45, z + 0.04], brick(order[f]))
      strip(y + 0.76, 0.14, 0.22, CREAM)
      for (let i = 0; i <= n; i++) {
        const x = Math.min(length - 0.3, Math.max(0.3, i * w))
        m.box([0.9, STOREY - 0.1, 0.1], [x, y + STOREY / 2, z + 0.05], brick(order[f]))
        m.cylinder(0.2, 0.2, 2.1, [x, y + 1.95, z + 0.18], around('spiral', 2), [0, 0, 0], 8, true)
        m.cylinder(0.34, 0.2, 0.34, [x, y + 3.12, z + 0.18], DARK, [0, 0, 0], 6, true).cylinder(0.22, 0.32, 0.24, [x, y + 0.98, z + 0.18], RED, [0, 0, 0], 6, true)
      }
    }
    if (f < FLOORS - 1) { strip(high - 0.34, 0.16, 0.3, CREAM); strip(high - 0.18, 0.24, 0.5, RED); strip(high + 0.06, 0.08, 0.56, CREAM) }
  }
  cornice(m, [0, length], TOP - 0.1, z, 0.7, false)
  wall(m, [0, length], [TOP + 0.6, TOP + 1.75], z + 0.1, brick('checker'))
  m.box([length, 0.2, 0.5], [length / 2, TOP + 1.8, z], RED).box([length, 1.1, 0.1], [length / 2, TOP + 1.2, z - 0.15], CREAM)
  for (let i = 0; i < n; i++) pinnacle(m, (i + 0.5) * w, TOP + 1.85, z, 0.85)
}

/** Domed turret on a corner of the wing. */
function turret(m: Model, [x, z]: P2, turn: number, s = 1.7) {
  m.box([s, TOP + 1.8 - GROUND, s], [x, (TOP + 1.8 + GROUND) / 2, z], brick('jagged', (p, n) => [(Math.abs(n.x) > 0.7 ? p.z : p.x) / (s / 2), p.y / 0.22]), [0, turn, 0])
  m.inside(place(x, 0, z, turn), () => {
    m.box([s + 0.7, 0.4, s + 0.7], [0, TOP + 1.9, 0], RED).box([s + 0.8, 0.1, s + 0.8], [0, TOP + 2.15, 0], CREAM)
    m.add(turned([[1.25, 0], [1.25, 1.4]], 8, { flat: true, phase: Math.PI / 8 }), brick('stripe', (p) => [0, p.y / 0.35]), [0, TOP + 2.2, 0])
    for (let i = 0; i < 4; i++) m.inside(place(0, 0, 0, (i / 4) * TAU), () => m.box([0.5, 0.7, 0.08], [0, TOP + 2.8, 1.16], SHADE).cylinder(0.25, 0.25, 0.08, [0, TOP + 3.15, 1.16], SHADE, [Math.PI / 2, 0, 0], 8))
    m.add(turned([[1.25, 0], [1.7, 0.35], [1.7, 0.55], [1.2, 0.62]], 8, { flat: true, phase: Math.PI / 8 }), RED, [0, TOP + 3.55, 0])
  })
  pomegranate(m, x, TOP + 4.1, z, 1.2)
}

/** Pier that closes the joint between two walls, with a minaret on top. */
function pier(m: Model, [x, z]: P2, y1: number, turn: number, s = 0.9) {
  m.box([s, y1 - GROUND, s], [x, (y1 + GROUND) / 2, z], brick('jagged', (p, n) => [(Math.abs(n.x) > 0.7 ? p.z : p.x) / s, p.y / 0.22]), [0, turn, 0])
  m.box([s + 0.3, 0.3, s + 0.3], [x, y1 + 0.1, z], RED, [0, turn, 0])
  pinnacle(m, x, y1 + 0.2, z, 1.15)
}

/** The tall tower the wing shows on 2nd Cross Street: balconies between giant columns below a second dome. */
function streetTower(m: Model, x0: number, x1: number, z: number) {
  const w = x1 - x0, x = (x0 + x1) / 2, back = z - w
  m.box([w, TOP + 3.6 - GROUND, w - 1], [x, (TOP + 3.6 + GROUND) / 2, z - w / 2 - 0.8], brick('stripe'))
  for (const s of [-1, 1]) m.box([0.2, TOP + 3.6 - GROUND, 1.2], [x + s * (w / 2 - 0.1), (TOP + 3.6 + GROUND) / 2, z - 0.88], brick('stripe'))
  for (let f = 0; f < FLOORS; f++) {
    const y = GROUND + f * STOREY
    wall(m, [x0, x1], [y, y + STOREY], z - 0.28, brick(f % 2 ? 'checker' : 'jagged'), f
      ? [-1, 0, 1].map((k) => ({ x: x + k * 1.35, w: 1.0, sill: y + 0.3, spring: y + 2.25, kind: 'round' as const, depth: 0.3, back: f === 2 && !k ? LIT : GLASS, bars: 1, band: 0.24 }))
      : [{ x, w: 3.3, sill: y + 0.05, spring: y + 1.7, kind: 'foil', depth: 0.9, back: SHADE, bars: 0, band: 0.42 }])
    if (f) { m.box([w - 1.7, 0.22, 0.75], [x, y - 0.02, z], RED); balustrade(m, [x0 + 0.95, x1 - 0.95], y + 0.08, z + 0.2) }
  }
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) for (const o of [0.3, 0.95]) column(m, x + s * (w / 2 - o), z - 0.02, GROUND + k * 2 * STOREY, GROUND + (k + 1) * 2 * STOREY - 0.05, 0.25)
  cornice(m, [x0, x1], TOP - 0.1, z - 0.25, 0.75, false)
  m.box([w + 1, 0.8, w], [x, TOP + 0.3, z - w / 2 - 0.35], RED)
  for (const [turn, at] of [[0, z - 0.4], [Math.PI / 2, 0], [-Math.PI / 2, 0], [Math.PI, 0]] as const) m.inside(place(x, 0, at || z - w / 2 - 0.4, turn), () => {
    const d = at ? 0.02 : w / 2 + 0.02
    wall(m, [-w / 2, w / 2], [TOP + 0.7, TOP + 3.6], d, brick('spiral'), [-1, 0, 1].map((k) => ({ x: k * 1.9, w: 1.1, sill: TOP + 1.3, spring: TOP + 2.4, depth: 0.25, bars: 0, band: 0.24 })))
    cornice(m, [-w / 2, w / 2], TOP + 3.4, d, 0.55, false)
  })
  const cz = z - w / 2 - 0.4, y = TOP + 4.1
  for (const s of [-1, 1]) for (const t of [-1, 1]) pinnacle(m, x + s * (w / 2 - 0.3), y, cz + t * (w / 2 - 0.3), 1.25)
  const R = 2.7, EIGHT = { flat: true, phase: Math.PI / 8 }
  m.add(turned([[R, 0], [R, 2.6]], 8, EIGHT), brick('stripe', (p) => [0, p.y / 0.42]), [x, y, cz])
  for (let i = 0; i < 8; i++) m.inside(place(x, y, cz, (i / 8) * TAU), () => {
    const face = R * Math.cos(Math.PI / 8)
    if (i % 2) m.box([0.75, 1.3, 0.08], [0, 1.15, face], SHADE).cylinder(0.375, 0.375, 0.08, [0, 1.8, face], SHADE, [Math.PI / 2, 0, 0], 10)
    else m.cylinder(0.62, 0.62, 0.1, [0, 1.4, face], CREAM, [Math.PI / 2, 0, 0], 16).cylinder(0.44, 0.44, 0.12, [0, 1.4, face], SHADE, [Math.PI / 2, 0, 0], 16)
  })
  m.add(turned([[R, 0], [R + 0.7, 0.55], [R + 0.7, 0.8], [R - 0.2, 0.95]], 8, EIGHT), RED, [x, y + 2.5, cz])
  pomegranate(m, x, y + 3.45, cz, 2.6)
  return back
}

/** The gate on Main Street: a court between two striped flanks under a pointed portal. */
function gate(m: Model, length: number) {
  const mid = length / 2, z = -2.6, flank = 3.3
  for (const s of [0, 1]) {
    const span: P2 = s ? [length - flank, length] : [0, flank], x = (span[0] + span[1]) / 2
    m.box([flank, TOP + 1.5 - GROUND, 3], [x, (TOP + 1.5 + GROUND) / 2, -2.05], brick('stripe'))
    wall(m, span, [GROUND, TOP + 1.5], -0.5, brick('jagged'), [1, 2, 3, 4, 5].map((f) => ({ x, w: 0.95, sill: GROUND + f * STOREY + 1, spring: GROUND + f * STOREY + 2.3, depth: 0.3, bars: 1, band: 0.26 })))
    cornice(m, span, TOP + 1.4, -0.5, 0.5, false)
    pinnacle(m, x - 1.1, TOP + 2.2, -0.9, 1.1)
    pinnacle(m, x + 1.1, TOP + 2.2, -0.9, 1.1)
    for (const o of [0.45, 1.2]) for (let k = 0; k < 2; k++) column(m, s ? length - flank - o : flank + o, z + 0.45, GROUND + k * 2.5 * STOREY, GROUND + (k + 1) * 2.5 * STOREY, 0.3, around('stripe', 1, 0.4))
  }
  const inner: P2 = [flank, length - flank]
  wall(m, inner, [GROUND, GROUND + 2.6 * STOREY], z, brick('checker'), [{ x: mid, w: 4.2, sill: GROUND + 0.05, spring: 4.6, kind: 'ogee', depth: 1.1, back: LIT, bars: 3, band: 0.9 }])
  wall(m, inner, [GROUND + 2.6 * STOREY, GROUND + 3 * STOREY], z, brick('stripe'))
  for (let f = 3; f < FLOORS; f++) {
    const y = GROUND + f * STOREY
    wall(m, inner, [y, y + STOREY], z, brick(f % 2 ? 'jagged' : 'spiral'), [-1, 0, 1].map((k) => ({ x: mid + k * 1.9, w: 1.35, sill: y + 0.4, spring: y + 2.1, kind: 'round' as const, depth: 0.3, back: f === 4 ? LIT : GLASS, bars: 1, band: 0.26 })))
    m.box([inner[1] - inner[0] - 2.9, 0.24, 1], [mid, y, z + 0.5], RED)
    balustrade(m, [inner[0] + 1.5, inner[1] - 1.5], y + 0.12, z + 0.85)
  }
  cornice(m, inner, TOP, z, 0.7, false)
  // Clock, dome and two smaller domes over the portal.
  const y = TOP + 0.7
  m.box([4.6, 4, 4], [mid, y + 2, z - 2.2], brick('checker'))
  m.inside(place(mid, 0, z - 0.2), () => clock(m, y + 2.2, 0.02, 1))
  cornice(m, [mid - 2.3, mid + 2.3], y + 3.8, z - 0.2, 0.5, false)
  pomegranate(m, mid, y + 4.7, z - 2.2, 2.1)
  for (const s of [-1, 1]) {
    m.add(turned([[1.05, 0], [1.05, 2]], 8, { flat: true, phase: Math.PI / 8 }), brick('stripe'), [mid + s * 3.7, y, z - 1.6])
    m.cylinder(1.35, 1.1, 0.4, [mid + s * 3.7, y + 2.1, z - 1.6], RED, [0, 0, 0], 8)
    pomegranate(m, mid + s * 3.7, y + 2.35, z - 1.6, 1.05)
  }
}

/** Corners of OSM relation 20279441 around its centre, anticlockwise seen from above, starting on 2nd Cross Street. */
const FOOT: P2[] = [[-28.88, -10.66], [-21.94, 17.31], [-17.28, 19.33], [2.54, 10.38], [9.15, 7.4], [16.26, 22.93], [30.81, 16.35], [13.06, -22.38], [-14.16, -13.47], [-22.48, -16.44]]

export function redMosque() {
  const m = new Model()
  const along = ([ax, az]: P2, [bx, bz]: P2, draw: (length: number) => void) => m.inside(place(ax, 0, az, Math.atan2(az - bz, bx - ax)), () => draw(Math.hypot(bx - ax, bz - az)))
  const [NW, SW, S, K1, K2, GATE_W, GATE_E, NE, STEP, N] = FOOT
  const front = Math.hypot(SW[0] - NW[0], SW[1] - NW[1]), dx = (SW[0] - NW[0]) / front, dz = (SW[1] - NW[1]) / front
  /** Point at x along the old front and `deep` behind it. */
  const at = (x: number, deep: number): P2 => [NW[0] + dx * x + dz * deep, NW[1] + dz * x - dx * deep]
  const corner = at(OLD, DEEP), party = at(OLD, 0)

  // 2nd Cross Street, left to right: minaret porch, bay, clock tower, bay, minaret porch, tower of the wing.
  along(NW, SW, (length) => {
    const z = -1.35
    porch(m, 1.95, 3.7, z - 1.4, -0.05, 4.3)
    oldBay(m, 6.0, 4.6, z)
    oldBay(m, OLD - 6.0, 4.6, z)
    clockTower(m, OLD / 2, -2.8)
    porch(m, OLD - 1.95, 3.7, z - 1.4, -0.05, 4.3)
    for (const x of [6.0, OLD - 6.0]) {
      const span: P2 = [x - 2.3, x + 2.3]
      for (const [y0, y1] of [[GROUND, FIRST], [FIRST + 0.85, EAVES]]) for (const s of [-1, 1]) column(m, x + s * 1.95, z + 0.3, y0, y1, 0.23)
      for (const y of [FIRST, EAVES]) cornice(m, span, y, z, 0.62)
      wall(m, span, [EAVES + 0.7, EAVES + 2.1], z + 0.15, brick('checker', (p) => [p.x / 0.56, p.y / 0.233]))
      m.box([4.6, 0.22, 0.5], [x, EAVES + 2.15, z + 0.05], RED)
      m.cylinder(1.05, 1.05, 0.34, [x, EAVES + 2.1, z + 0.1], RED, [Math.PI / 2, 0, 0], 20).cylinder(0.72, 0.72, 0.06, [x, EAVES + 2.15, z + 0.29], brick('checker', (p) => [p.x / 0.36, p.y / 0.18]), [Math.PI / 2, 0, 0], 20)
      pinnacle(m, x, EAVES + 3.05, z + 0.05, 0.95)
    }
    streetTower(m, OLD + 0.1, length, -0.45)
  })

  // The cut corner and the short side towards Bankshall Street belong to the old house as well.
  for (const [a, b] of [[N, NW], [STEP, N]] as const) along(a, b, (length) => {
    const z = -0.7, n = 2, w = length / n
    for (let i = 0; i < n; i++) oldBay(m, (i + 0.5) * w, w, z, i ? 'checker' : 'spiral')
    for (let i = 0; i <= n; i++) for (const [y0, y1] of [[GROUND, FIRST], [FIRST + 0.85, EAVES]]) column(m, Math.min(length - 0.3, Math.max(0.3, i * w)), z + 0.3, y0, y1, 0.24)
    for (const y of [FIRST, EAVES]) cornice(m, [0, length], y, z, 0.55)
    wall(m, [0, length], [EAVES + 0.7, EAVES + 2.1], z + 0.15, brick('checker', (p) => [p.x / 0.56, p.y / 0.233]))
    m.box([length, 0.22, 0.5], [length / 2, EAVES + 2.15, z + 0.05], RED).box([length, 1.3, 0.1], [length / 2, EAVES + 1.4, z - 0.1], CREAM)
    for (let i = 0; i < n; i++) pinnacle(m, (i + 0.5) * w, EAVES + 2.2, z + 0.05, 1.1)
  })
  pier(m, [N[0] + 0.35, N[1] + 0.55], EAVES + 2.1, 0.35, 1)

  // The wing: Bankshall Street, the lane to the east, Main Street, and what shows above the neighbours and the old roof.
  along(NE, STEP, (l) => wing(m, l, { arcade: true }))
  along(GATE_E, NE, (l) => wing(m, l, { pairs: false }))
  along(GATE_W, GATE_E, (l) => gate(m, l))
  along(K2, GATE_W, (l) => wing(m, l, { from: 3 }))
  along(K1, K2, (l) => wing(m, l, { from: 3 }))
  along(S, K1, (l) => wing(m, l, { from: 3 }))
  along(STEP, corner, (l) => wing(m, l, { from: 3, y0: EAVES - 0.5 }))
  along(corner, party, (l) => m.inside(place(0, 0, 0), () => wing(m, l - 7.4, { from: 3, y0: EAVES - 0.5 })))
  turret(m, [NE[0] - 0.75, NE[1] + 1.05], 0.42)
  turret(m, [STEP[0] + 1.05, STEP[1] + 0.95], 0.3, 1.5)
  for (const [p, turn] of [[GATE_E, -0.42], [GATE_W, -0.42], [S, 0.42]] as const) pier(m, [p[0] * 0.975, p[1] * 0.975], TOP + 1.8, turn, 1.1)

  deck(m, [at(0, 1), at(OLD, 1), corner, STEP, N], EAVES + 0.7, ROOF)
  deck(m, [party, SW, S, K1, K2, GATE_W, GATE_E, NE, STEP, corner], TOP + 0.6, ROOF)
  return m.build()
}
