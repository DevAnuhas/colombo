/** The second level: where the decks of the flyovers are, what stands around them, and what they look like. */
import { Mesh, type Scene } from 'three'
import { OVERHEAD, type Collision } from '../ride/Collision'
import { Model, modelMaterial, type Finish } from '../world/model'
import { TURN, type SceneData } from './scene'

const STEP = 0.9 // the highest edge that still counts as driving onto a deck rather than under it
const CELL = 16
const RIM = 0.55 // from the edge of the carriageway to the outside of the parapet
const RAIL = 0.9, SLAB = 0.95, FLOOR = -0.3

type Point = [number, number, number]
/** A point of the line down the middle: height, which way the road runs, and half the width of the carriageway. */
interface Station { x: number; z: number; h: number; u: number; v: number; half: number }
interface Span { road: number; a: Station; b: Station }

export class Decks {
  private readonly cells = new Map<number, Span[]>()
  /** The stations of every raised road, by its number. */
  readonly lines: Map<number, Station[]>

  constructor({ roads, raised }: Pick<SceneData, 'roads' | 'raised'>) {
    // Roads that follow on from each other or fork share the line across at their joint, as wide as the widest of them.
    const joints = new Map<string, [number, number, number]>()
    this.lines = new Map(raised.map(([road, ...heights]) => {
      const [, , , , width, ...flat] = roads[road]
      const points = heights.map((h, i) => {
        const a = Math.max(0, i - 1) * 2, b = Math.min(heights.length - 1, i + 1) * 2, u = flat[b] - flat[a], v = flat[b + 1] - flat[a + 1], l = Math.hypot(u, v)
        return { x: flat[i * 2] / 10, z: flat[i * 2 + 1] / 10, h: h / 100, u: u / l, v: v / l, half: width / 20 }
      })
      for (const { x, z, u, v } of [points[0], points.at(-1)!]) {
        const [su, sv, half] = joints.get(`${x},${z}`) ?? [0, 0, 0], turn = su * u + sv * v < 0 ? -1 : 1
        joints.set(`${x},${z}`, [su + u * turn, sv + v * turn, Math.max(half, width / 20)])
      }
      return [road, points]
    }))
    for (const [road, points] of this.lines) {
      for (const p of [points[0], points.at(-1)!]) {
        const [u, v, half] = joints.get(`${p.x},${p.z}`)!, l = Math.hypot(u, v) * (u * p.u + v * p.v < 0 ? -1 : 1)
        Object.assign(p, { u: u / l, v: v / l, half })
      }
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i], span = { road, a, b }, reach = Math.max(a.half, b.half) + RIM
        for (let cx = Math.floor((Math.min(a.x, b.x) - reach) / CELL); cx <= Math.floor((Math.max(a.x, b.x) + reach) / CELL); cx++)
          for (let cz = Math.floor((Math.min(a.z, b.z) - reach) / CELL); cz <= Math.floor((Math.max(a.z, b.z) + reach) / CELL); cz++) {
            const list = this.cells.get(cx * 65536 + cz)
            if (list) list.push(span)
            else this.cells.set(cx * 65536 + cz, [span])
          }
      }
    }
  }

  /** Height of the deck here, if there is one. `except` leaves out the deck that carries a road. */
  at(x: number, z: number, except = -1): number | undefined {
    let best = 1, height: number | undefined
    for (const { road, a, b } of this.cells.get(Math.floor(x / CELL) * 65536 + Math.floor(z / CELL)) ?? []) {
      if (road === except) continue
      // How far past the line across the road at one end, and short of the one at the other: no gap or step in a bend.
      const past = (x - a.x) * a.u + (z - a.z) * a.v, short = (b.x - x) * b.u + (b.z - z) * b.v
      if (past < -0.01 || short < -0.01) continue
      const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, past) / (Math.max(0, past) + Math.max(0, short) || 1)
      const off = Math.abs((x - a.x) * dz - (z - a.z) * dx) / Math.hypot(dx, dz) / (a.half + (b.half - a.half) * t + RIM)
      if (off < best) { best = off; height = a.h + (b.h - a.h) * t }
    }
    return height
  }

  /** The deck under something that was at height `near` a moment ago. Nothing for traffic that passes below. */
  under(x: number, z: number, near: number) {
    const h = this.at(x, z)
    return h !== undefined && h <= near + STEP ? h : undefined
  }
}

const CONCRETE: Finish = { color: '#a8a294', rough: 0.9 }, ASPHALT: Finish = { color: '#454240', rough: 0.95 }, PAINT: Finish = { color: '#e6e4da', rough: 0.7 }

export function buildFlyovers(scene: Scene, { roads, lanes, piers }: SceneData, decks: Decks, collision: Collision) {
  const material = modelMaterial(), barriers: number[] = [], columns: number[] = []
  const m = new Model()
  for (const [road, line] of decks.lines) {
    const oneway = roads[road][2], n = line.length
    /** A point across the road from a station: from 1 at the left edge of the carriageway to -1 at the right one, and so many metres further out. */
    const at = (i: number, side: number, out: number, y: number): Point => {
      const { x, z, u, v, half } = line[i], w = side * half + Math.sign(side) * out
      return [x + v * w, y, z - u * w]
    }
    // No parapet where the other deck of a fork joins on, and it only grows once the ramp has left the street.
    const open = line.map((_, i) => [1, -1].map((side) => { const [x, , z] = at(i, side, RIM + 0.05, 0); return decks.at(x, z, road) !== undefined }))
    for (const [end, next] of [[0, 1], [n - 1, n - 2]]) for (const side of [0, 1]) open[end][side] ||= open[next][side]
    const rail = line.map(({ h }, i) => open[i].map((gap) => (gap ? 0 : RAIL * Math.min(1, Math.max(0, (h - 0.08) / 0.4)))))
    const section = (i: number, solid: boolean): Point[] => {
      const { h } = line[i], [left, right] = rail[i], y = h - 0.02
      const top = [at(i, 1, RIM, y + left), at(i, 1, RIM - 0.2, y + left), at(i, 1, RIM - 0.32, y), at(i, -1, RIM - 0.32, y), at(i, -1, RIM - 0.2, y + right), at(i, -1, RIM, y + right)]
      return solid ? [at(i, -1, RIM, FLOOR), at(i, 1, RIM, FLOOR), ...top] : [at(i, -0.5, 0, h - SLAB), at(i, 0.5, 0, h - SLAB), at(i, 1, RIM, h - 0.4), ...top, at(i, -1, RIM, h - 0.4)]
    }
    // Earth between retaining walls while the ramp is low, a slab on piers after that.
    for (let i = 0; i < n - 1; ) {
      const solid = Math.min(line[i].h, line[i + 1].h) < OVERHEAD
      let j = i + 1
      while (j < n - 1 && Math.min(line[j].h, line[j + 1].h) < OVERHEAD === solid) j++
      m.loft(Array.from({ length: j - i + 1 }, (_, k) => section(i + k, solid)), CONCRETE, { smooth: false, caps: false })
      if (solid) for (const [k, s] of [[i, -1], [j, 1]]) m.loft([FLOOR, line[k].h - 0.02].map((y) => [at(k, -s, RIM, y), at(k, s, RIM, y)]), CONCRETE, { closed: false }) // the wall where the slab takes over
      i = j
    }
    const strip = (from: number, to: number, side: number, w: number, lift: number, finish: Finish, out = 0) =>
      m.loft(Array.from({ length: to - from + 1 }, (_, k) => [w / 2, -w / 2].map((d) => { const { x, z, u, v, h, half } = line[from + k], c = side * half + Math.sign(side) * out + d; return [x + v * c, h + lift, z - u * c] as Point })), finish, { closed: false, caps: false })
    const first = line[0].h < 0.01 ? 1 : 0, last = line[n - 1].h < 0.01 ? n - 2 : n - 1 // markings start a little up the ramp
    m.loft(line.map(({ h }, i) => [at(i, 1, 0.22, h + 0.02), at(i, -1, 0.22, h + 0.02)]), ASPHALT, { closed: false, caps: false })
    for (const [k, side] of [1, -1].entries()) for (let i = 0; i < n - 1; i++) {
      if (i >= first && i < last && rail[i][k] && rail[i + 1][k]) strip(i, i + 1, side, 0.12, 0.045, PAINT, -0.2)
      if (rail[i][k] < 0.3 && rail[i + 1][k] < 0.3) continue
      const h = (line[i].h + line[i + 1].h) / 2
      for (const out of h < OVERHEAD ? [RIM - 0.3, RIM] : [RIM - 0.3]) {
        const [ax, , az] = at(i, side, out, 0), [bx, , bz] = at(i + 1, side, out, 0)
        barriers.push(ax, az, bx, bz, h)
      }
    }
    const count = lanes[road * 2] + lanes[road * 2 + 1]
    for (let k = 1; k < count; k++) for (let i = first; i < last; i += oneway ? 2 : 1) {
      const side = 1 - (2 * k) / count, a = line[i], b = line[i + 1], t = 0.4
      if (!oneway) { strip(i, i + 1, side, 0.12, 0.045, PAINT); continue } // no overtaking on a ramp with oncoming traffic
      const [x0, , z0] = at(i, side, 0, 0), [x1, , z1] = at(i + 1, side, 0, 0), p = (s: number, d: number): Point => [x0 + (x1 - x0) * s + a.v * d, a.h + (b.h - a.h) * s + 0.045, z0 + (z1 - z0) * s - a.u * d]
      m.loft([[p(0, 0.06), p(0, -0.06)], [p(t, 0.06), p(t, -0.06)]], PAINT, { closed: false, caps: false })
    }
  }
  for (let i = 0; i < piers.length; i += 5) {
    const [x, z, turn, cm, dm] = piers.slice(i, i + 5), h = cm / 100 - SLAB, px = x / 10, pz = z / 10, a = turn * TURN, across = dm / 10
    m.cylinder(0.62, 0.62, h + 2.4, [px, h / 2 - 1.2, pz], CONCRETE, undefined, 16)
    m.box([across * 1.15, 0.7, 1.3], [px, h - 0.3, pz], CONCRETE, [0, -a, 0])
    columns.push(px, pz, 0.62)
  }
  const mesh = new Mesh(m.build(), material)
  mesh.castShadow = mesh.receiveShadow = true
  scene.add(mesh)
  collision.addBarriers('flyovers', barriers)
  collision.addPosts('piers', columns)
}
