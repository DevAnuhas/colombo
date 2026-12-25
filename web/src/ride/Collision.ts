/** 2D collision against walls, shoreline and posts in a uniform grid, plus whatever is moving nearby. */

const CELL = 12
export const OVERHEAD = 2.6 // metres; whoever is higher is on a flyover and passes over what stands on the ground
const key = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096)

export type Obstacle = 'building' | 'water' | 'post' | 'traffic'
/** A post is a segment without length, `r` thick. It only stops what is between `low` and `high` metres above the street. */
interface Segment { owner: string; what: Obstacle; r: number; ax: number; az: number; bx: number; bz: number; low: number; high: number }
export interface Hit { nx: number; nz: number; depth: number; what: Obstacle }

export class Collision {
  private readonly cells = new Map<number, Segment[]>()
  private readonly cellsOf = new Map<string, Set<number>>()
  /** Circles around vehicles that people on foot walk into: x, z, radius repeated. Vehicles sort it out in game/Motors. */
  movers: number[] = []
  /** Told about the walls of every tile that loads, for the map. */
  onWalls: (owner: string, walls: Float32Array) => void = () => {}

  add(owner: string, walls: Float32Array, shore: Float32Array) {
    this.onWalls(owner, walls)
    for (const [data, what] of [[walls, 'building'], [shore, 'water']] as const)
      for (let i = 0; i < data.length; i += 4) {
        const [ax, az, bx, bz] = data.subarray(i, i + 4)
        this.insert({ owner, what, r: 0, ax, az, bx, bz, low: -Infinity, high: OVERHEAD })
      }
  }

  /** Parapets of flyovers: both ends and the height of the deck, repeated. Traffic below a high one passes freely. */
  addBarriers(owner: string, barriers: number[]) {
    for (let i = 0; i < barriers.length; i += 5) {
      const [ax, az, bx, bz, h] = barriers.slice(i, i + 5)
      this.insert({ owner, what: 'building', r: 0, ax, az, bx, bz, low: h < OVERHEAD ? -Infinity : h - 1.5, high: h + 1.5 })
    }
  }

  /** Trunks, lamp posts and bollards: x, z, radius repeated. */
  addPosts(owner: string, posts: number[]) {
    for (let i = 0; i < posts.length; i += 3) this.insert({ owner, what: 'post', r: posts[i + 2], ax: posts[i], az: posts[i + 1], bx: posts[i], bz: posts[i + 1], low: -Infinity, high: OVERHEAD })
  }

  private insert(segment: Segment) {
    const { owner, ax, az, bx, bz, r } = segment
    let touched = this.cellsOf.get(owner)
    if (!touched) this.cellsOf.set(owner, (touched = new Set()))
    for (let cx = Math.floor((Math.min(ax, bx) - r) / CELL); cx <= Math.floor((Math.max(ax, bx) + r) / CELL); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - r) / CELL); cz <= Math.floor((Math.max(az, bz) + r) / CELL); cz++) {
        const k = key(cx, cz)
        touched.add(k)
        const cell = this.cells.get(k)
        if (cell) cell.push(segment)
        else this.cells.set(k, [segment])
      }
  }

  remove(owner: string) {
    for (const k of this.cellsOf.get(owner) ?? []) {
      const rest = this.cells.get(k)!.filter((s) => s.owner !== owner)
      if (rest.length) this.cells.set(k, rest)
      else this.cells.delete(k)
    }
    this.cellsOf.delete(owner)
  }

  /** Deepest overlap of a circle `y` metres above the street with any obstacle, with the direction that resolves it. */
  circle(x: number, z: number, radius: number, y = 0): Hit | null {
    let best: Hit | null = null
    for (const s of this.near(x - radius, z - radius, x + radius, z + radius)) {
      if (y < s.low || y > s.high) continue
      const dx = s.bx - s.ax, dz = s.bz - s.az
      const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)))
      const px = x - (s.ax + dx * t), pz = z - (s.az + dz * t)
      const distance = Math.hypot(px, pz), depth = radius + s.r - distance
      if (depth <= 0 || distance === 0) continue
      if (!best || depth > best.depth) best = { nx: px / distance, nz: pz / distance, depth, what: s.what }
    }
    return best
  }

  /** The same for somebody on foot, who cannot walk through vehicles either. */
  bump(x: number, z: number, radius: number, y = 0): Hit | null {
    let best = this.circle(x, z, radius, y)
    for (let i = 0; i < this.movers.length; i += 3) {
      const px = x - this.movers[i], pz = z - this.movers[i + 1], distance = Math.hypot(px, pz), depth = radius + this.movers[i + 2] - distance
      if (depth > 0 && distance > 0 && (!best || depth > best.depth)) best = { nx: px / distance, nz: pz / distance, depth, what: 'traffic' }
    }
    return best
  }

  /** Fraction of the way from a to b that is clear of building walls (1 when nothing blocks it). One can see over a parapet. */
  clear(ax: number, az: number, bx: number, bz: number): number {
    let t = 1
    const rx = bx - ax, rz = bz - az
    for (const s of this.near(Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz))) {
      if (s.what !== 'building' || s.high !== OVERHEAD) continue
      const sx = s.bx - s.ax, sz = s.bz - s.az, cross = rx * sz - rz * sx
      if (Math.abs(cross) < 1e-9) continue
      const u = ((s.ax - ax) * sz - (s.az - az) * sx) / cross
      const v = ((s.ax - ax) * rz - (s.az - az) * rx) / cross
      if (u >= 0 && u < t && v >= 0 && v <= 1) t = u
    }
    return t
  }

  private *near(x0: number, z0: number, x1: number, z1: number) {
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) yield* this.cells.get(key(cx, cz)) ?? []
  }
}
