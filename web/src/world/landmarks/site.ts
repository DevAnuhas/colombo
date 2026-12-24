/** What landmarks are built from: walls lofted over real footprints, ledges, fins, roofs and lettering, all in world metres. */
import { ShapeUtils, Vector2 } from 'three'
import { inset } from '../../kit/buildings'
import { lookCode, type LookName } from '../../kit/looks'
import { frame, MeshBuilder, type Frame, type Rgb, type Vec3 } from '../../kit/MeshBuilder'
import { LETTERS, SIGNS, SKIN } from '../../kit/styles'
import type { Hero } from '../../tiles/format'

export type P2 = [x: number, z: number]
/** Outline of a building, in the direction that makes `frame` normals point outwards. */
export type Ring = P2[]
export type Section = [y: number, ring: Ring]

export interface Cladding {
  color: string
  look?: LookName
  /** Used when there is no look. */
  skin?: keyof typeof SKIN
  /** Storey heights; whole storeys are fitted into the wall. The ground storey only counts for walls that start at 0. */
  floor?: number
  ground?: number
  /** Shade a lofted shape as one curved surface instead of a stack of bands. */
  soft?: boolean
}
/** One stretch of wall between two corners. */
export interface Face { index: number; length: number; nx: number; nz: number }
export type Pick = (face: Face) => Partial<Cladding> | false | undefined

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb
const flat = (r: Ring) => Float64Array.from(r.flat())
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const TAU = Math.PI * 2

/** Ring moved inwards by d, outwards when negative. */
export function grow(ring: Ring, d: number): Ring {
  const out = inset(flat(ring), -d)
  return ring.map((_, i) => [out[i * 2], out[i * 2 + 1]])
}
export const circle = (x: number, z: number, r: number, sides = 48, phase = 0): Ring => Array.from({ length: sides }, (_, k) => { const a = phase + (k / sides) * TAU; return [x + Math.cos(a) * r, z + Math.sin(a) * r] })
/** Rectangle of width w along the direction `turn` (radians from +x towards +z) and depth d. */
export function rect(x: number, z: number, w: number, d: number, turn = 0): Ring {
  const c = Math.cos(turn), s = Math.sin(turn)
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as P2[]).map(([i, k]) => [x + (c * i * w - s * k * d) / 2, z + (s * i * w + c * k * d) / 2])
}
export const middle = (r: Ring): P2 => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]
export const scaled = (r: Ring, k: number, [x, z] = middle(r)): Ring => r.map((p) => [x + (p[0] - x) * k, z + (p[1] - z) * k])
export const edge = (r: Ring, i: number): Frame => { const a = r[(i + r.length) % r.length], b = r[(i + 1) % r.length]; return frame(a[0], a[1], b[0], b[1]) }
/** The edge whose outside faces the direction (x, z) best, longer edges first. */
export function facing(r: Ring, x: number, z: number): Frame {
  const l = Math.hypot(x, z)
  return r.map((_, i) => edge(r, i)).reduce((a, b) => ((b.nx * x + b.nz * z) / l * Math.sqrt(b.length) > (a.nx * x + a.nz * z) / l * Math.sqrt(a.length) ? b : a))
}
const perimeter = (r: Ring) => r.reduce((s, _, i) => s + edge(r, i).length, 0)

/** Point indices of every stretch without a corner. A round ring is one stretch that ends where it starts. */
function stretches(ring: Ring, round = false) {
  const n = ring.length, edges = ring.map((_, i) => edge(ring, i))
  const corner = edges.map((e, i) => { const p = edges[(i + n - 1) % n]; return !round && e.nx * p.nx + e.nz * p.nz < 0.88 })
  const first = Math.max(0, corner.indexOf(true)), out: number[][] = []
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n
    if (!k || corner[i]) out.push([i])
    out.at(-1)!.push((i + 1) % n)
  }
  return out
}
/** Outward directions at the points of a stretch, averaged over the edges that meet there. */
function outwards(ring: Ring, run: number[]): P2[] {
  const e = run.slice(1).map((b, k) => frame(ring[run[k]][0], ring[run[k]][1], ring[b][0], ring[b][1])), loop = run[0] === run.at(-1)
  return run.map((_, k) => {
    const a = e[k - 1] ?? (loop ? e.at(-1)! : e[k]), b = e[k] ?? (loop ? e[0] : e[k - 1]), x = a.nx + b.nx, z = a.nz + b.nz, l = Math.hypot(x, z) || 1
    return [x / l, z / l]
  })
}

export class Site extends MeshBuilder {
  /** Walls to bump into that the map does not have: x0, z0, x1, z1 repeated. */
  readonly obstacles: number[] = []

  constructor(readonly x0: number, readonly z0: number) { super(0.02) }

  override vert(x: number, y: number, z: number, n: Vec3, u = 0, v = 0) { return super.vert(x - this.x0, y, z - this.z0, n, Math.max(0, u), Math.max(0, v)) }

  /** Set the paint; `y0` to `y1` is the wall that whole storeys have to fill. */
  use({ look, skin = 'concrete', color, floor = 3.6, ground = 0 }: Cladding, y0 = 0, y1 = 0) {
    if (!look) return this.paint(rgb(color), SKIN[skin])
    const low = y0 > 1 ? 0 : ground, count = Math.max(1, Math.round((y1 - y0 - low) / floor)), f = (y1 - y0 - low) / count
    return this.paint(rgb(color), lookCode(look), Math.round((y0 > 1 ? y0 % f : Math.max(0, y0) + low) * 1000), Math.round(f * 1000))
  }

  /** Walls through a stack of outlines with the same number of points, bottom to top. `pick` changes or drops single faces. */
  walls(sections: Section[], c: Cladding, pick?: Pick) {
    const y0 = sections[0][0], y1 = sections.at(-1)![0], widest = sections.reduce((a, b) => (perimeter(b[1]) > perimeter(a[1]) ? b : a))[1]
    this.top = Math.max(y0, y1)
    for (const [index, run] of stretches(widest, c.soft).entries()) {
      const along = [0]
      for (let k = 1; k < run.length; k++) along.push(along[k - 1] + Math.hypot(widest[run[k]][0] - widest[run[k - 1]][0], widest[run[k]][1] - widest[run[k - 1]][1]))
      const length = along.at(-1)!, whole = frame(...widest[run[0]], ...widest[run.at(-1)!])
      if (length < 0.05) continue
      const change = pick?.({ index, length, nx: whole.nx, nz: whole.nz })
      if (change === false) continue
      const clad = { ...c, ...change }
      this.use(clad, y0, y1)
      const out = sections.map(([, ring]) => (perimeter(ring) > 0.2 ? outwards(ring, run) : outwards(widest, run)))
      /** Slope of the wall between two outlines, as metres outwards per metre climbed at each point. */
      const lean = (i: number, k: number) => {
        const [ya, a] = sections[i], [yb, b] = sections[i + 1], p = run[k], n = out[i][k], d = (b[p][0] - a[p][0]) * n[0] + (b[p][1] - a[p][1]) * n[1]
        return [d, yb - ya]
      }
      const climbed = run.map(() => 0)
      for (let i = 0; i + 1 < sections.length; i++) {
        const row = (s: number) => run.map((p, k) => {
          let [d, h] = lean(i, k)
          if (clad.soft) { const [e, g] = lean(Math.min(sections.length - 2, Math.max(0, s === i ? i - 1 : i + 1)), k), l = Math.hypot(d, h) || 1, m = Math.hypot(e, g) || 1; d = d / l + e / m; h = h / l + g / m }
          const l = Math.hypot(d, h) || 1, n = out[s][k], q = sections[s][1][p]
          return this.vert(q[0], sections[s][0], q[1], [(n[0] * h) / l, -d / l, (n[1] * h) / l], along[k], clad.look ? length : climbed[k])
        })
        const low = row(i)
        run.forEach((_, k) => { climbed[k] += Math.hypot(...lean(i, k)) })
        const high = row(i + 1)
        for (let k = 0; k + 1 < run.length; k++) { this.tri(low[k], high[k + 1], low[k + 1]); this.tri(low[k], high[k], high[k + 1]) }
      }
    }
    return this
  }

  /** Level or sloping surface over an outline. */
  lid(ring: Ring, y: number | ((x: number, z: number) => number), color: string, skin: keyof typeof SKIN = 'slab', down = false) {
    const at = typeof y === 'number' ? () => y : y, [cx, cz] = middle(ring), gx = at(cx - 1, cz) - at(cx, cz), gz = at(cx, cz - 1) - at(cx, cz), l = Math.hypot(gx, 1, gz) * (down ? -1 : 1)
    this.use({ color, skin })
    this.top = at(cx, cz)
    const v = ring.map(([x, z]) => this.vert(x, at(x, z), z, [gx / l, 1 / l, gz / l], Math.abs(x - cx), Math.abs(z - cz)))
    for (const [a, b, c] of ShapeUtils.triangulateShape(ring.map((p) => new Vector2(...p)), [])) {
      const up = (ring[b][1] - ring[a][1]) * (ring[c][0] - ring[a][0]) - (ring[b][0] - ring[a][0]) * (ring[c][1] - ring[a][1]) > 0
      if (up !== down) this.tri(v[a], v[b], v[c])
      else this.tri(v[a], v[c], v[b])
    }
    return this
  }

  /** Upright polygon on a wall frame, as distance along and height pairs. Whole storeys are fitted between `y0` and `y1`. */
  gable(f: Frame, points: [u: number, y: number][], c: Cladding, d = 0, y0 = 0, y1 = Math.max(...points.map((p) => p[1]))) {
    this.use(c, y0, y1)
    this.top = y1
    const length = Math.max(...points.map((p) => p[0])), v = points.map(([u, y]) => this.vert(...MeshBuilder.at(f, u, y, d), [f.nx, 0, f.nz], u, c.look ? length : y))
    for (const [a, b, e] of ShapeUtils.triangulateShape(points.map((p) => new Vector2(...p)), [])) {
      const turn = (points[b][0] - points[a][0]) * (points[e][1] - points[a][1]) - (points[b][1] - points[a][1]) * (points[e][0] - points[a][0])
      if (turn > 0) this.tri(v[a], v[e], v[b])
      else this.tri(v[a], v[b], v[e])
    }
    return this
  }

  /** Box standing out from a wall with its own facade on the front. */
  panel(f: Frame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, c: Cladding, edge = c.color) {
    const w = u1 - u0, P = (u: number, y: number) => MeshBuilder.at(f, u, y, d1)
    this.use(c, y0, y1)
    this.top = y1
    this.quad([P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y1)], [f.nx, 0, f.nz], c.look ? [[0, w], [w, w], [w, w], [0, w]] : [[0, y0], [w, y0], [w, y1], [0, y1]])
    this.use({ color: edge }).box(f, u0, u1, y0, y1, d0, d1, 'fk')
    return this
  }

  /** Walls, roof and parapet in one go. */
  mass(ring: Ring, y0: number, y1: number, c: Cladding, { roof = '#a9a69d', rim = 0.9, pick }: { roof?: string; rim?: number; pick?: Pick } = {}) {
    this.walls([[y0, ring], [y1, ring]], c, pick)
    if (y0 > 1) this.lid(ring, y0, c.color, 'concrete', true)
    this.lid(ring, y1, roof)
    if (rim) this.hoop(ring, 0.02, 0.28, y1 - 0.05, y1 + rim, c.color, 'concrete', true)
    return this
  }

  /** Ledge, coping or balcony around an outline, from `out` metres outside it to `back` metres inside. */
  hoop(ring: Ring, out: number, back: number, y0: number, y1: number, color: string, skin: keyof typeof SKIN = 'concrete', open = false, pick?: Pick) {
    const a = grow(ring, out), b = grow(ring, -back), n = ring.length
    this.walls([[y0, a], [y1, a]], { color, skin }, pick)
    this.use({ color, skin })
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, f = edge(ring, i)
      if (pick?.({ index: i, length: f.length, nx: f.nx, nz: f.nz }) === false) continue
      for (const [y, dir] of [[y1, 1], [y0, -1]] as const) if (dir > 0 || y > 1) this.quad([[a[i][0], y, a[i][1]], [a[j][0], y, a[j][1]], [b[j][0], y, b[j][1]], [b[i][0], y, b[i][1]]], [0, dir, 0])
      if (open) this.quad([[b[i][0], y0, b[i][1]], [b[j][0], y0, b[j][1]], [b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]]], [-f.nx, 0, -f.nz])
    }
    return this
  }

  /** Frames at even steps around an outline, one at either end of every face. */
  *stations(ring: Ring, pitch: number, pick?: Pick): Generator<{ f: Frame; i: number; count: number; face: Face }> {
    for (const [index, run] of stretches(ring).entries()) {
      const e = run.slice(1).map((b, k) => frame(...ring[run[k]], ...ring[b])), n = outwards(ring, run), length = e.reduce((s, f) => s + f.length, 0)
      const whole = frame(...ring[run[0]], ...ring[run.at(-1)!]), face = { index, length, nx: whole.nx, nz: whole.nz }
      if (length < 0.05 || pick?.(face) === false) continue
      const loop = run[0] === run.at(-1), count = Math.max(1, Math.round(length / pitch))
      for (let i = 0, k = 0, past = 0; i <= count - (loop ? 1 : 0); i++) {
        const u = (i / count) * length
        while (k + 1 < e.length && u > past + e[k].length) past += e[k++].length
        const t = Math.min(1, (u - past) / e[k].length), x = lerp(n[k][0], n[k + 1][0], t), z = lerp(n[k][1], n[k + 1][1], t), l = Math.hypot(x, z)
        yield { f: { x: e[k].x + e[k].tx * (u - past), z: e[k].z + e[k].tz * (u - past), nx: x / l, nz: z / l, tx: -z / l, tz: x / l, length }, i, count, face }
      }
    }
  }

  /** Piers or fins at even steps around an outline. */
  fins(ring: Ring, pitch: number, w: number, d: number, y0: number, y1: number, color: string, skin: keyof typeof SKIN = 'concrete', pick?: Pick) {
    this.use({ color, skin })
    this.top = y1
    for (const { f, i, count } of this.stations(ring, pitch, pick)) {
      const at = i === 0 && count > 0 ? w / 2 : i === count ? -w / 2 : 0, loop = f.length > 0 && Math.abs(perimeter(ring) - f.length) < 0.1
      this.box(f, (loop ? 0 : at) - w / 2, (loop ? 0 : at) + w / 2, y0, y1, -0.05, d, 'k')
    }
    return this
  }

  /** Posts and two rails along an outline. */
  railing(ring: Ring, y: number, h = 1.2, color = '#d5d8d8', pitch = 2.4) {
    this.fins(ring, pitch, 0.07, 0.07, y, y + h, color, 'steel')
    for (const k of [0.5, 1]) this.hoop(ring, 0.07, 0, y + h * k - 0.07, y + h * k, color, 'steel')
    return this
  }

  /** Row of round columns with base and capital in front of a wall, `d` metres out. */
  columns(f: Frame, u0: number, u1: number, pitch: number, r: number, y0: number, y1: number, d: number, color: string) {
    const count = Math.max(1, Math.round((u1 - u0) / pitch))
    this.use({ color })
    this.top = y1
    for (let i = 0; i <= count; i++) {
      const u = lerp(u0, u1, i / count), [x, , z] = MeshBuilder.at(f, u, 0, d), w = r * 1.35
      this.tube(x, z, r, y0 + r, y1 - r * 0.9, 12, false)
      this.box(f, u - w, u + w, y0, y0 + r, d - w, d + w, '').box(f, u - w, u + w, y1 - r * 0.9, y1, d - w, d + w, '')
    }
    return this
  }

  /** Balustrade along an outline: turned posts between piers under a coping. */
  balustrade(ring: Ring, y: number, color: string, h = 1.1) {
    this.walls([[y, ring], [y + h - 0.2, ring]], { look: 'slats', color, floor: h })
    this.hoop(ring, 0.1, 0.35, y + h - 0.2, y + h, color, 'concrete', true)
    return this.fins(ring, 4.2, 0.6, 0.12, y, y + h + 0.12, color)
  }

  /** Triangular gable of a temple front with the two slopes behind it; `deep` metres back from the wall. */
  pediment(f: Frame, u0: number, u1: number, y: number, rise: number, deep: number, color: string, roof = color, d = 0) {
    const m = (u0 + u1) / 2, l = Math.hypot(m - u0, rise), P = (u: number, h: number, o: number) => MeshBuilder.at(f, u, h, o)
    this.gable(f, [[u0, y], [u1, y], [m, y + rise]], { color }, d - 0.5)
    this.use({ color: roof })
    for (const [a, k] of [[u0, -1], [u1, 1]] as const) this.quad([P(a, y, d + 0.3), P(m, y + rise, d + 0.3), P(m, y + rise, -deep), P(a, y, -deep)], [(f.tx * k * rise) / l, Math.abs(m - u0) / l, (f.tz * k * rise) / l])
    for (const a of [u0, u1]) this.beam(P(a, y + 0.1, d), P(m, y + rise + 0.1, d), 0.9, 0.6, color)
    return this.beam(P(u0, y, d), P(u1, y, d), 0.9, 0.6, color)
  }

  /** Flight of steps going down from a wall. */
  steps(f: Frame, u0: number, u1: number, y: number, run: number, color: string, count = Math.round(y / 0.32)) {
    this.use({ color })
    this.top = y
    for (let i = 0; i < count; i++) this.box(f, u0, u1, 0, y * (1 - i / count), 0, ((i + 1) / count) * run, 'kb')
    return this
  }

  /** Upright box around a centre. */
  block(x: number, z: number, w: number, d: number, y0: number, y1: number, turn: number, color: string, skin: keyof typeof SKIN = 'concrete') {
    const r = rect(x, z, w, d, turn)
    this.walls([[y0, r], [y1, r]], { color, skin })
    this.lid(r, y1, color, skin)
    if (y0 > 1) this.lid(r, y0, color, skin, true)
    return this
  }

  /** Square member between two points. */
  beam(a: Vec3, b: Vec3, w: number, h: number, color: string, skin: keyof typeof SKIN = 'concrete') {
    const d = b.map((v, i) => v - a[i]), l = Math.hypot(...d) || 1, [dx, dy, dz] = d.map((v) => v / l)
    const s = Math.hypot(dx, dz) < 0.05 ? [1, 0, 0] : [dz / Math.hypot(dx, dz), 0, -dx / Math.hypot(dx, dz)]
    const t = [s[1] * dz - s[2] * dy, s[2] * dx - s[0] * dz, s[0] * dy - s[1] * dx]
    const p = (e: Vec3, i: number, k: number): Vec3 => [0, 1, 2].map((c) => e[c] + (s[c] * i * w) / 2 + (t[c] * k * h) / 2) as Vec3
    this.use({ color, skin })
    this.top = Math.max(a[1], b[1])
    for (const [i0, k0, i1, k1, n] of [[1, -1, 1, 1, s], [-1, -1, -1, 1, s.map((v) => -v)], [-1, 1, 1, 1, t], [-1, -1, 1, -1, t.map((v) => -v)]] as [number, number, number, number, Vec3][])
      this.quad([p(a, i0, k0), p(a, i1, k1), p(b, i1, k1), p(b, i0, k0)], n)
    for (const [e, k] of [[a, -1], [b, 1]] as const) this.quad([p(e, -1, -1), p(e, 1, -1), p(e, 1, 1), p(e, -1, 1)], [dx * k, dy * k, dz * k])
    return this
  }

  /** Round member along a line of points. */
  pipe(points: Vec3[], r: number, color: string, sides = 8, skin: keyof typeof SKIN = 'metal') {
    this.use({ color, skin })
    this.top = Math.max(...points.map((p) => p[1]))
    let last: number[] = []
    points.forEach((p, i) => {
      const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)], d = b.map((v, k) => v - a[k]), l = Math.hypot(...d) || 1, [dx, dy, dz] = d.map((v) => v / l)
      const flatness = Math.hypot(dx, dz), s = flatness < 0.05 ? [1, 0, 0] : [dz / flatness, 0, -dx / flatness], t = [s[1] * dz - s[2] * dy, s[2] * dx - s[0] * dz, s[0] * dy - s[1] * dx]
      const row = Array.from({ length: sides }, (_, k) => {
        const c = Math.cos((k / sides) * TAU), e = Math.sin((k / sides) * TAU), n = [0, 1, 2].map((m) => s[m] * c + t[m] * e) as Vec3
        return this.vert(p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r, n)
      })
      if (last.length) for (let k = 0; k < sides; k++) { const j = (k + 1) % sides; this.tri(last[k], last[j], row[k]); this.tri(last[j], row[j], row[k]) }
      last = row
    })
    return this
  }

  /** Turned shape: radius and height pairs from the bottom up. */
  lathe(x: number, z: number, rows: [r: number, y: number][], c: Cladding, sides = 24) {
    return this.walls(rows.map(([r, y]) => [y, circle(x, z, Math.max(r, 0.01), sides)]), { soft: true, ...c })
  }

  /** Curved panel given as rows of points, bottom to top, each running so that the outside is where `frame` points. */
  sheet(rows: Vec3[][], c: Cladding, across: number, y0: number, y1: number, both = false) {
    this.use(c, y0, y1)
    this.top = y1
    const n = rows[0].length, at = (i: number, k: number) => rows[Math.min(rows.length - 1, Math.max(0, i))][Math.min(n - 1, Math.max(0, k))]
    for (const side of both ? [1, -1] : [1]) {
      const v = rows.map((row, i) => row.map((p, k) => {
        const a = at(i, k - 1), b = at(i, k + 1), l = at(i - 1, k), h = at(i + 1, k), t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], u = [h[0] - l[0], h[1] - l[1], h[2] - l[2]]
        const m = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]], size = Math.hypot(...m)
        // At a point the row has no width; borrow the direction from the row next to it.
        const o: Vec3 = size > 1e-5 ? [(m[0] / size) * side, (m[1] / size) * side, (m[2] / size) * side] : [0, side, 0]
        return this.vert(p[0], p[1], p[2], o, (k / (n - 1)) * across, across)
      }))
      for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k + 1 < n; k++) {
        const [a, b, d, e] = [v[i][k], v[i][k + 1], v[i + 1][k + 1], v[i + 1][k]]
        if (side > 0) { this.tri(a, d, b); this.tri(a, e, d) } else { this.tri(a, b, d); this.tri(a, d, e) }
      }
    }
    return this
  }

  /** Hipped roof over four corners, or a gabled one when `hip` is 0. */
  hip(ring: Ring, y: number, rise: number, { over = 0.8, hip = 1, color = '#a4553a', skin = 'tile' as keyof typeof SKIN, wall = '#d9d2c0' } = {}) {
    const first = edge(ring, 0).length + edge(ring, 2).length >= edge(ring, 1).length + edge(ring, 3).length ? 0 : 1
    const o = grow(ring, over), [a, b, c, d] = [0, 1, 2, 3].map((i) => o[(first + i) % 4]), m = (p: P2, q: P2): P2 => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
    const e0 = m(d, a), e1 = m(b, c), half = Math.hypot(b[0] - c[0], b[1] - c[1]) / 2, run = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]), k = Math.min(0.5, (half * hip) / run), top = y + rise
    const r0: P2 = [lerp(e0[0], e1[0], k), lerp(e0[1], e1[1], k)], r1: P2 = [lerp(e1[0], e0[0], k), lerp(e1[1], e0[1], k)]
    this.top = top
    const face = (p: P2, q: P2, s: P2, t?: P2) => {
      const f = frame(...p, ...q), away = Math.abs((s[0] - p[0]) * f.nx + (s[1] - p[1]) * f.nz), l = Math.hypot(away, rise), n: Vec3 = [(f.nx * rise) / l, away / l, (f.nz * rise) / l], u = (v: P2) => (v[0] - p[0]) * f.tx + (v[1] - p[1]) * f.tz + 2
      this.use({ color, skin })
      if (t) this.quad([[p[0], y, p[1]], [q[0], y, q[1]], [s[0], top, s[1]], [t[0], top, t[1]]], n, [[2, 0], [u(q), 0], [u(s), l], [u(t), l]])
      else this.triangle([[p[0], y, p[1]], [q[0], y, q[1]], [s[0], top, s[1]]], n, [[2, 0], [u(q), 0], [u(s), l]])
    }
    face(a, b, r1, r0)
    face(c, d, r0, r1)
    if (hip) { face(b, c, r1); face(d, a, r0) }
    else for (const [p, q, s] of [[b, c, r1], [d, a, r0]] as [P2, P2, P2][]) { const f = frame(...p, ...q); this.use({ color: wall, skin: 'blank' }); this.triangle([[p[0], y, p[1]], [q[0], y, q[1]], [s[0], top, s[1]]], [f.nx, 0, f.nz]) }
    this.lid(o, y - 0.02, wall, 'concrete', true)
    this.hoop(o, 0.06, 0, y - 0.22, y + 0.04, wall)
    return this
  }

  /** Name on a wall, `w` metres wide; `turned` runs it upwards. */
  letters(f: Frame, u: number, y: number, w: number, text: (typeof LETTERS)[number], color: string, d = 0.35, turned = false) {
    this.use({ color, skin: 'letters' })
    this.a = SIGNS.shop + SIGNS.stall + LETTERS.indexOf(text)
    this.top = y
    const h = w / 4, [i, k] = turned ? [h / 2, w / 2] : [w / 2, h / 2], P = (s: number, t: number) => MeshBuilder.at(f, u + s * i, y + t * k, d)
    // Seen from outside, u runs from right to left on an outline.
    this.quad([P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], [f.nx, 0, f.nz], turned ? [[0, 0], [0, 10], [10, 10], [10, 0]] : [[10, 0], [0, 0], [0, 10], [10, 10]])
    return this
  }

  /** Make an outline solid for vehicles. */
  solid(ring: Ring) { ring.forEach((p, i) => this.obstacles.push(...p, ...ring[(i + 1) % ring.length])) }
}

/** A landmark reads its own footprints by name. */
export interface Place { at: P2; ring(part: string, piece?: number): Ring; base(part: string, piece?: number): number; count(part: string): number }
export const placeOf = ({ at, parts }: Hero): Place => ({ at, ring: (part, piece = 0) => parts[part][piece].ring, base: (part, piece = 0) => parts[part][piece].base, count: (part) => parts[part].length })
export type Landmark = (s: Site, place: Place) => void
export type { Frame, Vec3 }
