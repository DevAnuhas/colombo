/**
 * Ambient vehicles on the road graph. Each one follows a lane path planned well ahead, and may only move into space it
 * has reserved, the way trains do. Reservations never overlap, so neither do vehicles. A junction is reserved in one
 * piece, up to where the tail clears it, so nobody stops in the middle and blocks the others. At a red light nobody
 * reserves anything past the stop line, so whoever has already claimed the road beyond it still clears the junction.
 */
import { Color, Frustum, InstancedMesh, Matrix4, Sphere, Vector3, type PerspectiveCamera, type Scene } from 'three'
import { handling, type Kind as VehicleKind } from '../game/Handling'
import type { Collision } from '../ride/Collision'
import { contactShade, modelMaterial } from '../world/model'
import { random } from '../world/plants'
import { place } from '../world/Scatter'
import { createFleet, type Kind } from './fleet'
import { GREEN, Lights, WARN } from './lights'
import type { SceneData } from './scene'

const FAR = 300, GONE = 380, SHY = 170 // metres from the player: farthest spawn, recycling distance, and how far away a spawn in plain sight goes unnoticed
const LIMIT = [6.5, 9.5, 12] // m/s by road rank
const LANE = 2.6 // metres a lane needs at the least
const STEP = 0.75 // metres between path points; every index and pose below counts these
const BRAKE = 3, HARD = 4, PULL = 2.3 // m/s2, HARD when a light changes
const GRIP = 3 // sideways, m/s2
const CREEP = 2.8 // m/s round the tightest corner
const MARGIN = 0.2 // metres kept free around a vehicle
const CAMERA_ROOM = 9 // whoever follows the player stays behind the chase camera too
const PATIENCE = 1.5 // seconds at a junction before others have to let you go first
const OVERDUE = 6 // seconds after which nobody may even roll into the space it is waiting for
const BERTH = 5 // metres between a waiting vehicle and the player, enough to swing out from
const CELL = 4
const FEWEST = 44 // vehicles that stay on the road however bad the jam
const APART = 2.5 // metres of height between a flyover and the street below it

export interface Player { x: number; y?: number; z: number; heading: number; speed: number; kind?: VehicleKind }
interface Edge { index: number; /** Marked lanes from a to b, and back. */ lanes: [number, number]; /** Heights of its points, on a flyover. */ y: Float32Array | null; a: number; b: number; oneway: boolean; ring: boolean; rank: number; half: number; pts: Float32Array; at: Float32Array; length: number; inset: [number, number]
  /** Usable width either side of the centreline, looking from a to b. Less than `half` where another carriageway overlaps. */
  left: number; right: number
}
interface Way { edge: Edge; forward: boolean }
/** Reserved space. `pose` is the path point it belongs to; -1 marks the vehicle's own body. */
interface Disc { x: number; y: number; z: number; r: number; car: Car; pose: number; cell: number }
/** Stretch of path through a junction: enter at `from` only when everything up to `to` is free. */
/** A stop line with lights: the last path point to wait at, and where on the path the nose is over the line. */
interface Stop { at: number; over: number; set: number; phase: number }
interface Crossing { from: number; to: number; /** Where the lane before it ends, and which way that was. */ cut: number; way: Way; into: Way }
const names: VehicleKind[] = ['tuktuk', 'ctb-bus', 'sedan', 'van']
interface Car {
  kind: Kind; index: number; live: boolean
  tint: Color
  lane: number; way: Way
  /** The path: points, speed limits and how far left and right of it there is road. Index 0 is path point `first`. */
  first: number; px: number[]; py: number[]; pz: number[]; top: number[]; left: number[]; right: number[]
  crossings: Crossing[]
  /** Stop lines with traffic lights ahead, by the path point where it waits. */
  stops: Stop[]
  /** The road before the one its path ends on. */
  before: Edge | null
  /** Path point under the front axle, and the last one reserved. */
  at: number; end: number
  held: Disc[]; body: Disc[]
  x: number; y: number; z: number; heading: number; speed: number
  idle: number; retry: number
  /** When it started waiting for a junction, what it asked for and who is in the way. */
  waiting: number; claim: number[]; blocker: Car | null
  /** Seconds stuck behind the player, and the path point where going round them ends. */
  behind: number; passing: number
  /** Not before this time may it change its mind about the next junction. */
  fickle: number; avoid: Edge | null
}

const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

/** The points of a path, one list per value. */
const tracks = ({ px, py, pz, top, left, right }: Car) => [px, py, pz, top, left, right]

export class Traffic {
  readonly lights: Lights
  private readonly edges: Edge[]
  /** Runs of roads that may not be driven one after the other. */
  private readonly banned: Set<string>
  /** Stop lines with lights, by road and direction: metres along the way, and where they are and which way traffic passes them. */
  private readonly lines = new Map<string, { at: number; set: number; phase: number; x: number; z: number; dx: number; dz: number }[]>()
  private readonly exits = new Map<number, Way[]>()
  private readonly cars: Car[] = []
  /** Parked cars and responding patrols also occupy lane space. */
  obstacles: Player[] = []
  readonly detailed = new Set<number>()
  private readonly fleet = createFleet()
  private readonly meshes: InstancedMesh[][]
  /** Ways a kind can take without ever running out of road, and places along them. */
  private readonly routes: { open: Set<string>; spots: { way: Way; s: number; x: number; z: number }[] }[]
  private readonly cells = new Map<number, Disc[]>()
  private random: () => number
  private readonly frustum = new Frustum()
  private readonly sphere = new Sphere(new Vector3(), 6)
  private readonly view = new Matrix4()
  private readonly p = { x: 0, y: 0, z: 0, heading: 0 }
  private now = 0
  /** When the street last filled up from empty. */
  private opened = 0

  constructor(scene: Scene, data: Pick<SceneData, 'roads' | 'lanes' | 'raised' | 'banned' | 'lights'>, private readonly collision: Collision, private readonly rise: (x: number, z: number, near: number) => number = () => 0, seed = 4) {
    this.random = random(seed)
    this.lights = new Lights(data)
    this.banned = new Set(data.banned.map(String))
    const heights = new Map(data.raised.map(([road, ...cm]) => [road, Float32Array.from(cm, (v) => v / 100)]))
    this.edges = data.roads.map(([a, b, oneway, rank, width, ...flat], index) => {
      const pts = Float32Array.from(flat, (v) => v / 10), at = new Float32Array(pts.length / 2)
      for (let i = 1; i < at.length; i++) at[i] = at[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1])
      return { index, lanes: [data.lanes[index * 2], data.lanes[index * 2 + 1]], y: heights.get(index) ?? null, a, b, oneway: !!oneway, ring: oneway === 2, rank, half: width / 20, pts, at, length: at.at(-1)!, inset: [0, 0], left: width / 20, right: width / 20 }
    })
    const leave = (node: number, way: Way) => { const list = this.exits.get(node); if (list) list.push(way); else this.exits.set(node, [way]) }
    for (const edge of this.edges) {
      leave(edge.a, { edge, forward: true })
      leave(edge.b, { edge, forward: false })
    }
    data.lights.forEach(([, ...stops], set) => {
      for (let i = 0; i < stops.length; i += 4) {
        const [road, end, dm, phase] = stops.slice(i, i + 4), key = `${road}:${end}`, { pts, at: run, length } = this.edges[road], way = end ? 1 : -1
        let k = 1
        while (k < run.length - 1 && run[k] < dm / 10) k++
        const [ax, az, bx, bz] = pts.subarray(k * 2 - 2, k * 2 + 2), l = run[k] - run[k - 1], dx = (bx - ax) / l, dz = (bz - az) / l, t = dm / 10 - run[k - 1]
        this.lines.set(key, [...(this.lines.get(key) ?? []), { at: end ? dm / 10 : length - dm / 10, set, phase, x: ax + dx * t, z: az + dz * t, dx: dx * way, dz: dz * way }])
      }
    })
    const measure = () => { for (const edge of this.edges) edge.inset = [this.stopLine(edge, true), this.stopLine(edge, false)] }
    measure()
    this.trim()
    measure() // narrower carriageways can have fewer lanes, and so fewer junctions
    this.routes = this.fleet.map((kind) => this.route(kind))

    const material = modelMaterial({ value: 0.12 }), shade = contactShade()
    this.meshes = this.fleet.map((kind, k) => {
      const parts: InstancedMesh[] = kind.geometry.map((g) => new InstancedMesh(g, material, kind.count))
      if (kind.decal) parts.push(new InstancedMesh(kind.decal.geometry, kind.decal.material, kind.count))
      const patch = shade.geometry.clone().scale(kind.wide * 1.5, 1, kind.long * 1.22).translate(0, 0.012, 0)
      parts.push(new InstancedMesh(patch, shade.material, kind.count))
      for (const mesh of parts) {
        mesh.frustumCulled = false
        mesh.receiveShadow = true
        scene.add(mesh)
      }
      parts[0].castShadow = parts[1].castShadow = true
      for (let index = 0; index < kind.count; index++) {
        const tint = new Color(kind.colors[(index * 3 + k) % kind.colors.length])
        this.cars.push({ kind, index, tint, live: false, held: [], body: [] } as unknown as Car)
      }
      return parts
    })
  }

  /** Where everybody is right now. */
  get positions() {
    return this.cars.flatMap(({ live, x, y, z, heading, speed, kind, index }, id) => {
      if (!live) return []
      const k = this.fleet.indexOf(kind)
      return [{ id, x, y, z, heading, speed, kind: names[k], color: kind.colors[(index * 3 + k) % kind.colors.length], long: kind.long, wide: kind.wide }]
    })
  }

  claimVehicle(id: number) {
    const car = this.cars[id]
    if (car.live) this.retire(car)
  }

  update(dt: number, player: Player, camera: PerspectiveCamera) {
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const step = Math.min(dt, 0.1)
    this.lights.now = this.now += step
    for (const car of this.cars) {
      if (car.live && Math.hypot(car.x - player.x, car.z - player.z) > GONE) this.retire(car)
      if (!car.live) this.spawn(car, player)
      if (car.live) this.drive(car, step, player)
    }
    this.draw(player, camera)
  }

  /** Start over around a player who has jumped somewhere else. The same seed brings the same traffic. */
  restart(seed?: number) {
    for (const car of this.cars) if (car.live) this.retire(car)
    if (seed !== undefined) {
      this.random = random(seed)
      this.now = 0
    }
    this.opened = this.now
  }

  private draw(player: Player, camera: PerspectiveCamera) {
    const matrix = new Float32Array(16), circles: number[] = []
    // Pack the two levels separately. A zero matrix still costs the GPU every
    // vertex of the unused high-detail model, including in both shadow passes.
    for (const parts of this.meshes) for (const mesh of parts) mesh.count = 0
    for (const [id, car] of this.cars.entries()) {
      if (!car.live) continue
      const { kind, x, y, z } = car
      const distance = Math.hypot(x - camera.position.x, z - camera.position.z)
      this.sphere.center.set(x, this.rise(x, z, y) + 1, z)
      if (!this.detailed.has(id) && (distance < 60 || this.frustum.intersectsSphere(this.sphere))) {
        const dx = Math.sin(car.heading) * kind.long * 0.6, dz = -Math.cos(car.heading) * kind.long * 0.6, front = this.rise(x + dx, z + dz, y), back = this.rise(x - dx, z - dz, y)
        place(matrix, 0, x, (front + back) / 2, z, car.heading, 1, 1, Math.atan2(front - back, kind.long * 1.2))
        const parts = this.meshes[this.fleet.indexOf(kind)]
        const body = parts[distance < 35 ? 0 : 1]
        body.setColorAt(body.count, car.tint)
        for (const mesh of parts) {
          if (mesh !== body && (mesh === parts[0] || mesh === parts[1])) continue
          const instances = mesh.instanceMatrix.array as Float32Array
          instances.set(matrix, mesh.count++ * 16)
        }
      }
      if (Math.hypot(x - player.x, z - player.z) > 14 || Math.abs(y - (player.y ?? 0)) > APART) continue
      const n = Math.max(2, Math.round(kind.long / kind.wide)), reach = kind.long - kind.wide
      for (let i = 0; i < n; i++) { const u = ((i / (n - 1)) * 2 - 1) * reach; circles.push(x + Math.sin(car.heading) * u, z - Math.cos(car.heading) * u, kind.wide) }
    }
    for (const parts of this.meshes) for (const mesh of parts) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    this.collision.movers = circles
  }

  // --- The road graph ----------------------------------------------------------------------------------------------

  /** Unit direction of travel at the start (or end) of a way. */
  private bearing({ edge: { pts }, forward }: Way, start: boolean) {
    const n = pts.length, first = forward === start, i = first ? 0 : n - 4, l = Math.hypot(pts[i + 2] - pts[i], pts[i + 3] - pts[i + 1]) || 1, k = (forward ? 1 : -1) / l
    return [(pts[i + 2] - pts[i]) * k, (pts[i + 3] - pts[i + 1]) * k]
  }
  /** Traffic can come out of this way's far end: false for a one-way street leading off. */
  private feeds({ edge, forward }: Way) { return !edge.oneway || !forward }
  /** The marked lanes, as far as there is room for them. */
  private lanes({ edge, forward }: Way) { return Math.max(1, Math.min(edge.lanes[forward ? 0 : 1], Math.floor((edge.oneway ? edge.left + edge.right : forward ? edge.left : edge.right) / LANE))) }
  /** Paths may cross here. A single lane that splits, like the exit of a roundabout, needs nobody to wait. */
  private isJunction(node: number) {
    const ways = this.exits.get(node)!, feeds = ways.filter((w) => this.feeds(w)), lanes = Math.max(...feeds.map((w) => this.lanes({ edge: w.edge, forward: !w.forward })))
    if (ways.length > 2) return feeds.length > 1 || lanes > 1
    return lanes > Math.min(...ways.map((w) => this.lanes(w.edge.oneway ? { edge: w.edge, forward: true } : w))) // or lanes end
  }

  /** How far before the node traffic on this edge has to stop to leave the roads crossing there clear. */
  private stopLine(edge: Edge, atStart: boolean) {
    const node = atStart ? edge.a : edge.b, [dx, dz] = this.bearing({ edge, forward: atStart }, true)
    let inset = 1.5
    if (this.isJunction(node)) for (const other of this.exits.get(node)!) {
      if (other.edge === edge || !this.feeds(other)) continue
      const [ox, oz] = this.bearing(other, true), across = Math.abs(dx * oz - dz * ox)
      if (across > 0.35) inset = Math.max(inset, (other.edge.half + 1) / Math.max(0.55, across))
    }
    return Math.min(inset, 11, edge.length * 0.42)
  }

  /** Mapped carriageways can lie closer together than they are wide. Share the overlap, or their lanes would run into each other. */
  private trim() {
    const samples = this.edges.map((edge) => {
      const out: number[][] = [], line = this.lanePath({ edge, forward: true }, 0, edge.inset[0], edge.length - edge.inset[1]), n = line.length
      for (let i = 0; i + 3 < n; i += 2) {
        const l = Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1]), dx = (line[i + 2] - line[i]) / l, dz = (line[i + 3] - line[i + 1]) / l
        for (let s = 0; s < l; s += 3) out.push([line[i] + dx * s, line[i + 1] + dz * s, dx, dz])
      }
      return out
    })
    this.edges.forEach((edge, i) => this.edges.forEach((other, k) => {
      const reach = edge.half + other.half
      if (i === k || !edge.y !== !other.y || Math.abs(edge.pts[0] - other.pts[0]) > edge.length + other.length + reach || Math.abs(edge.pts[1] - other.pts[1]) > edge.length + other.length + reach) return
      for (const [x, z, dx, dz] of samples[i]) for (const [ox, oz, ex, ez] of samples[k]) {
        const rx = ox - x, rz = oz - z
        if (Math.abs(rx * dx + rz * dz) > 2 || Math.abs(dx * ex + dz * ez) < 0.8) continue
        const side = rx * dz - rz * dx, share = Math.max(1.2, (Math.abs(side) * edge.half) / reach)
        if (Math.abs(side) > reach || Math.abs(side) < 1) continue
        if (side > 0) edge.left = Math.min(edge.left, share)
        else edge.right = Math.min(edge.right, share)
      }
    }))
  }

  private usable(kind: Kind, { edge, forward }: Way) {
    if (edge.rank < kind.rank || (edge.oneway && !forward)) return false
    if (edge.oneway) return edge.left + edge.right > kind.wide * 2 + 0.8
    const apart = this.offset({ edge, forward: true }, 0, kind.wide) + this.offset({ edge, forward: false }, 0, kind.wide)
    return edge.half > (kind.wide > 1 ? 3.2 : 2.5) && apart > 2 * (kind.wide + MARGIN) + 0.1 // two of a kind have to fit past each other
  }
  /** Ways that may follow on from this one: no U-turns, and no hairpins for a bus. */
  private onward(kind: Kind, way: Way) {
    const [dx, dz] = this.bearing(way, false)
    return this.exits.get(way.forward ? way.edge.b : way.edge.a)!.filter((next) => {
      const [nx, nz] = this.bearing(next, true)
      return next.edge !== way.edge && !this.banned.has(`${way.edge.index},${next.edge.index}`) && this.usable(kind, next) && nx * dx + nz * dz > (kind.wide > 1 ? -0.25 : -0.6)
    })
  }
  private key({ edge, forward }: Way) { return `${edge.index}:${forward ? 1 : 0}` }

  private route(kind: Kind) {
    let ways = this.edges.flatMap((edge) => [{ edge, forward: true }, { edge, forward: false }]).filter((w) => this.usable(kind, w))
    // Drop ways that lead nowhere until none are left.
    for (let open = new Set(ways.map((w) => this.key(w))); ; open = new Set(ways.map((w) => this.key(w)))) {
      const rest = ways.filter((w) => this.onward(kind, w).some((n) => open.has(this.key(n))))
      if (rest.length < ways.length) { ways = rest; continue }
      const spots = ways.flatMap((way) => {
        const { edge } = way, out = [], lead = edge.inset[way.forward ? 0 : 1] + kind.long * 2 + 1
        for (let s = lead; s < edge.length - edge.inset[way.forward ? 1 : 0] - 4; s += 12) {
          const [x, z] = this.lanePath(way, 0, s, s + 0.1)
          out.push({ way, s, x, z })
        }
        return out
      })
      return { open, spots }
    }
  }

  private offset(way: Way, lane: number, wide: number) {
    const { edge, forward } = way, left = forward ? edge.left : edge.right, lanes = this.lanes(way), k = Math.min(lanes - 1, Math.floor(lane * lanes))
    if (edge.oneway) return Math.min(((k + 0.5) * (left + edge.right)) / lanes - edge.right, left - wide - 0.25)
    const mine = edge.lanes[forward ? 0 : 1], share = (2 * edge.half * mine) / (edge.lanes[0] + edge.lanes[1]) // the side with more lanes has more of the road
    return Math.min(edge.half - share + ((k + 0.5) * share) / lanes, left - wide - 0.25)
  }

  /** Points `offset` metres left of the centreline between two distances along a way, corners rounded. */
  private lanePath({ edge: { pts, at, length }, forward }: Way, offset: number, s0: number, s1: number) {
    const point = (s: number) => {
      const d = Math.min(length, Math.max(0, forward ? s : length - s))
      let i = 1
      while (i < at.length - 1 && at[i] < d) i++
      const t = (d - at[i - 1]) / (at[i] - at[i - 1] || 1)
      return [pts[i * 2 - 2] + (pts[i * 2] - pts[i * 2 - 2]) * t, pts[i * 2 - 1] + (pts[i * 2 + 1] - pts[i * 2 - 1]) * t]
    }
    let line = [point(s0)]
    for (let i = 1; i < at.length - 1; i++) {
      const k = forward ? i : at.length - 1 - i, s = forward ? at[k] : length - at[k]
      if (s > s0 + 0.2 && s < s1 - 0.2) line.push([pts[k * 2], pts[k * 2 + 1]])
    }
    line.push(point(s1))
    line = line.map(([x, z], i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)]
      const ux = x - a[0], uz = z - a[1], vx = b[0] - x, vz = b[1] - z, u = Math.hypot(ux, uz), v = Math.hypot(vx, vz)
      const nx = (u ? uz / u : 0) + (v ? vz / v : 0), nz = -(u ? ux / u : 0) - (v ? vx / v : 0), n = Math.hypot(nx, nz) || 1
      const miter = u && v ? Math.min(1.4, 2 / n) : 1
      return [x + (nx / n) * offset * miter, z + (nz / n) * offset * miter]
    })
    for (let round = 0; round < 2 && line.length > 2; round++)
      line = [line[0], ...line.slice(1).flatMap((q, i) => { const p = line[i]; return [[p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]] }), line.at(-1)!]
    return line.flat()
  }

  // --- Paths -------------------------------------------------------------------------------------------------------

  /** Carry the path on along a line, at the heights that `level` gives from its start (0) to its end (1). */
  private append(car: Car, line: number[], limit: number, left: number, right: number, level: (t: number) => number) {
    const { px, py, pz } = car, long = line.reduce((sum, _, i) => i > 1 && i % 2 === 0 ? sum + Math.hypot(line[i] - line[i - 2], line[i + 1] - line[i - 1]) : sum, 0) || 1, first = px.length
    if (!px.length) { px.push(line[0]); py.push(level(0)); pz.push(line[1]); car.top.push(limit); car.left.push(left); car.right.push(right) }
    let x = px.at(-1)!, z = pz.at(-1)!
    for (let i = 0; i < line.length; i += 2) for (let d = Math.hypot(line[i] - x, line[i + 1] - z); d >= STEP; d -= STEP) {
      x += ((line[i] - x) / d) * STEP
      z += ((line[i + 1] - z) / d) * STEP
      px.push(x); py.push(level(Math.min(1, ((px.length - first) * STEP) / long))); pz.push(z); car.top.push(limit); car.left.push(left); car.right.push(right)
    }
  }
  /** Height of a way `s` metres along it. */
  private level({ edge: { y, at, length }, forward }: Way, s: number) {
    if (!y) return 0
    const d = Math.min(length, Math.max(0, forward ? s : length - s))
    let i = 1
    while (i < at.length - 1 && at[i] < d) i++
    return y[i - 1] + ((y[i] - y[i - 1]) * (d - at[i - 1])) / (at[i] - at[i - 1] || 1)
  }
  /** Note the traffic lights on the way just added, at the place where the path from index `from` on crosses their line. */
  private watch(car: Car, way: Way, from: number, passed = -Infinity) {
    const { kind, px, pz, first } = car, nose = (kind.long - kind.base / 2) / STEP
    for (const { at, set, phase, x, z, dx, dz } of this.lines.get(this.key(way)) ?? []) {
      if (at <= passed) continue
      const past = (i: number) => (px[i] - x) * dx + (pz[i] - z) * dz
      let i = from
      while (i < px.length - 1 && (past(i) < 0 || Math.hypot(px[i] - x, pz[i] - z) > way.edge.half + 4)) i++
      const over = first + i - nose - (i > from && past(i) > 0 ? past(i) / (past(i) - past(i - 1)) : 0)
      car.stops.push({ at: Math.floor(over - 0.3 / STEP), over, set, phase })
    }
    car.stops.sort((a, b) => a.over - b.over)
  }

  /** Plan through the next node and along the way after it. */
  private extend(car: Car) {
    const { kind, way, px, pz } = car, { open } = this.routes[this.fleet.indexOf(kind)], [dx, dz] = this.bearing(way, false)
    const score = (w: Way) => {
      const [nx, nz] = this.bearing(w, true), { pts } = w.edge, i = w.forward ? 0 : pts.length - 2, x = pts[i] + nx * 14, z = pts[i + 1] + nz * 14
      const queue = this.cars.filter((o) => o.live && o !== car && o.speed < 2 && Math.hypot(o.x - x, o.z - z) < 20).length
      // A queue on the exits must not make another lap of the roundabout
      // the best route forever. Check the planned lane for an earlier visit.
      let loop = false
      if (way.edge.ring && w.edge.ring) {
        for (let j = px.length - 20; j >= 0; j -= 3) {
          if (Math.hypot(px[j] - pts[i], pz[j] - pts[i + 1]) < 4) { loop = true; break }
        }
      }
      return nx * dx + nz * dz + w.edge.rank * 0.3 + this.random() * 1.6 - queue * 0.5 - (w.edge === car.avoid ? 9 : 0) - (loop ? 25 : 0)
    }
    const choices = this.onward(kind, way).filter((w) => open.has(this.key(w))), legal = choices.filter((w) => !this.banned.has(`${car.before?.index},${way.edge.index},${w.edge.index}`))
    const next = (legal.length ? legal : choices).map((w) => ({ w, s: score(w) })).reduce((a, b) => (b.s > a.s ? b : a)).w
    const { edge } = next, node = next.forward ? edge.a : edge.b, off = this.offset(next, car.lane, kind.wide), i0 = edge.inset[next.forward ? 0 : 1], i1 = edge.inset[next.forward ? 1 : 0]
    const lane = this.lanePath(next, off, i0, edge.length - i1), before = px.length, limit = LIMIT[edge.rank] * kind.pace

    // A curve from the end of one lane into the start of the other.
    const x0 = px.at(-1)!, z0 = pz.at(-1)!, h = Math.hypot(lane[0] - x0, lane[1] - z0) * 0.38, [ex, ez] = this.bearing(next, true), curve: number[] = []
    for (let i = 1; i <= 12; i++) {
      const t = i / 12, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
      curve.push(a * x0 + b * (x0 + dx * h) + c * (lane[0] - ex * h) + d * lane[0], a * z0 + b * (z0 + dz * h) + c * (lane[1] - ez * h) + d * lane[1])
    }
    const y0 = car.py.at(-1)!, y1 = this.level(next, i0)
    this.append(car, curve, Math.min(limit, LIMIT[way.edge.rank] * kind.pace), 1.4, 1.4, (t) => y0 + (y1 - y0) * t)
    const after = px.length, spare = edge.half - kind.wide + 0.35
    this.append(car, lane, limit, spare - off, spare + off, (t) => this.level(next, i0 + (edge.length - i0 - i1) * t))
    car.before = way.edge
    car.way = next
    car.avoid = null

    for (let round = 0; round < 3; round++) for (let i = Math.max(1, before - 3); i < px.length - 1; i++) {
      px[i] = (px[i - 1] + 2 * px[i] + px[i + 1]) / 4
      pz[i] = (pz[i - 1] + 2 * pz[i] + pz[i + 1]) / 4
    }
    this.watch(car, next, before)
    for (let i = Math.max(2, before - 5); i < px.length - 2; i++) {
      const bend = Math.abs(turnBetween(Math.atan2(px[i + 2] - px[i], pz[i + 2] - pz[i]), Math.atan2(px[i] - px[i - 2], pz[i] - pz[i - 2])))
      car.top[i] = Math.min(car.top[i], Math.max(CREEP, Math.sqrt((GRIP * 2 * STEP) / (bend + 1e-3))))
    }
    if (!this.isJunction(node)) return
    const from = car.first + before - 1 - Math.ceil((kind.long - kind.base / 2 + 0.6) / STEP), to = car.first + after + Math.ceil((kind.long + kind.base / 2 + 0.4) / STEP), last = car.crossings.at(-1)
    if (last && from <= last.to + 1) last.to = to // no room to stop between the two: take them together
    else car.crossings.push({ from, to, cut: car.first + before, way, into: next })
  }

  /** Forget everything after the lane it is in and pick another way out of the next junction. */
  private replan(car: Car) {
    const next = car.crossings[0]
    if (!next || car.end > next.from) return
    for (const list of tracks(car)) list.length = next.cut - car.first
    car.stops = car.stops.filter((s) => s.at < next.cut)
    Object.assign(car, { way: next.way, before: null, avoid: next.into.edge, crossings: [], claim: [], blocker: null }) // but keep the place in the queue
    this.plan(car)
  }

  /** Keep the path well ahead of what may be reserved, and past the end of every junction on it. */
  private plan(car: Car) {
    for (let guard = 0; guard < 40; guard++) {
      const end = car.first + car.px.length, last = car.crossings.at(-1)
      if (end > car.at + 80 && (!last || end > last.to + 26)) break
      this.extend(car)
    }
    const spare = Math.floor(car.at) - car.first - 24
    if (spare < 40) return
    for (const list of tracks(car)) list.splice(0, spare)
    car.first += spare
  }

  /** Position of the body when the front axle is at path point `s`. Both axles stay on the path. */
  private pose(car: Car, s: number) {
    const spot = (v: number) => { const k = Math.min(car.px.length - 1.001, Math.max(0, v - car.first)), i = Math.floor(k), t = k - i; return [car.px[i] + (car.px[i + 1] - car.px[i]) * t, car.pz[i] + (car.pz[i + 1] - car.pz[i]) * t] }
    const [fx, fz] = spot(s), [rx, rz] = spot(s - car.kind.base / STEP), p = this.p
    p.x = (fx + rx) / 2
    p.z = (fz + rz) / 2
    p.y = car.py[Math.min(car.py.length - 1, Math.max(0, Math.round(s) - car.first))]
    p.heading = Math.atan2(fx - rx, rz - fz)
    return p
  }

  // --- Reservations ------------------------------------------------------------------------------------------------

  private cell(x: number, z: number) { return (Math.floor(x / CELL) + 4096) * 8192 + Math.floor(z / CELL) + 4096 }

  /** Discs that cover all of the body at a pose, or enough of it to sweep out the space it needs on the way. */
  private cover(car: Car, s: number, whole: boolean) {
    const { long, wide } = car.kind, r = wide + MARGIN, k = Math.sqrt(r * r - wide * wide), reach = long - k, { x, z, heading } = this.pose(car, s)
    const n = whole ? Math.ceil(reach / k) + 1 : long > 3 ? 5 : 2, out: number[] = [], dx = Math.sin(heading), dz = -Math.cos(heading)
    for (let i = 0; i < n; i++) { const u = reach * (1 - (2 * i) / (n - 1)); out.push(x + dx * u, z + dz * u) }
    return out
  }
  private reserve(car: Car, s: number, whole = false) {
    const list = whole ? car.body : car.held, spots = this.cover(car, s, whole), r = car.kind.wide + MARGIN
    for (let i = 0; i < spots.length; i += 2) {
      const disc: Disc = { x: spots[i], y: this.p.y, z: spots[i + 1], r, car, pose: whole ? -1 : s, cell: this.cell(spots[i], spots[i + 1]) }
      list.push(disc)
      const cell = this.cells.get(disc.cell)
      if (cell) cell.push(disc)
      else this.cells.set(disc.cell, [disc])
    }
  }
  private free(disc: Disc) {
    const cell = this.cells.get(disc.cell)!
    cell[cell.indexOf(disc)] = cell.at(-1)!
    cell.pop()
  }
  /** Somebody else's reservation in the way at a pose. */
  private taken(car: Car, s: number, whole = false): Car | null {
    const spots = this.cover(car, s, whole), r = car.kind.wide + MARGIN, reach = r + 1.5, { y } = this.p
    for (let i = 0; i < spots.length; i += 2) {
      const x = spots[i], z = spots[i + 1]
      for (let cx = Math.floor((x - reach) / CELL); cx <= Math.floor((x + reach) / CELL); cx++) for (let cz = Math.floor((z - reach) / CELL); cz <= Math.floor((z + reach) / CELL); cz++)
        for (const d of this.cells.get((cx + 4096) * 8192 + cz + 4096) ?? []) if (d.car !== car && Math.abs(d.y - y) < APART && (d.x - x) ** 2 + (d.z - z) ** 2 < (d.r + r) ** 2) return d.car
    }
    return null
  }
  /** Lower goes first: whoever has waited longest, with a head start for traffic on a roundabout. */
  private turn(car: Car) { return (car.waiting || this.now) - (car.crossings[0]?.way.edge.ring ? 6 : 0) }
  /** Reserve a stretch completely or not at all, leaving alone what others have been claiming for longer than `respect` seconds. */
  private take(car: Car, from: number, to: number, respect: number) {
    for (let s = from; s <= to; s++) { const other = this.taken(car, s); if (other) return other }
    for (const o of this.cars) {
      if (!o.live || o === car || !o.claim.length || this.now - o.waiting < respect || this.turn(o) >= this.turn(car) || Math.hypot(o.x - car.x, o.z - car.z) > 90 || Math.abs(o.y - car.y) > APART) continue
      // Whoever stands in the way of a claim, directly or down the line, has to be let out first.
      let behind: Car | null = o
      for (let n = 0; n < 8 && behind && behind !== car; n++) behind = behind.blocker
      if (behind === car) continue
      const reach = (o.kind.wide + car.kind.wide + 2 * MARGIN) ** 2
      for (let s = from; s <= to; s++) { const mine = this.cover(car, s, false); for (let i = 0; i < mine.length; i += 2) for (let j = 0; j < o.claim.length; j += 2) if ((mine[i] - o.claim[j]) ** 2 + (mine[i + 1] - o.claim[j + 1]) ** 2 < reach) return o }
    }
    for (let s = from; s <= to; s++) this.reserve(car, s)
    car.end = to
    return null
  }

  /** The light is green, and stays so, or at least amber, until this vehicle is over the line. */
  private go(car: Car, { at, set, phase }: Stop) {
    const { colour, left } = this.lights.show(set, phase)
    let speed = car.speed, wait = 0.8
    for (let s = Math.ceil(car.at); s <= at; s++) wait += STEP / Math.max(1, speed = Math.min(car.top[s - car.first], Math.sqrt(speed ** 2 + 2 * PULL * STEP)))
    return colour === GREEN && wait < left + WARN
  }

  /** The light changes while there is room to brake: give back everything beyond the line. */
  private halt(car: Car) {
    const light = car.stops[0]
    if (!light || light.at >= car.end || this.lights.show(light.set, light.phase).colour === GREEN) return
    const junction = car.crossings.find((c) => c.from >= car.at && c.from < light.at && light.at < c.to), at = junction?.from ?? light.at
    if (((junction?.from ?? light.over) - car.at) * STEP < (car.speed * car.speed) / (2 * HARD)) return
    while (car.held.length && car.held.at(-1)!.pose > at) this.free(car.held.pop()!)
    car.end = at
  }

  /** Reserve the braking distance ahead. `wall` is where the player stands in the way. */
  private advance(car: Car, wall: number) {
    this.halt(car)
    const want = car.at + ((car.speed * car.speed) / (2 * BRAKE) + car.speed * 0.7 + 4) / STEP
    while (car.end < want) {
      const next = car.end + 1, crossing = car.crossings.find((c) => next > c.from && next <= c.to), light = car.stops.find((s) => s.over >= car.end)
      // Wait at the line, or before the junction when there is no room to stop between it and the line.
      if (light && (next > light.at || (crossing && light.at < crossing.to)) && !this.go(car, light)) {
        Object.assign(car, { waiting: 0, claim: [], blocker: null, idle: 0 })
        return
      }
      if (crossing && (this.now < car.retry || wall < crossing.to)) return // with the player in there, leave the junction to others
      car.blocker = this.take(car, next, crossing ? crossing.to : next, crossing ? 0 : OVERDUE)
      if (!car.blocker) { car.waiting = 0; car.claim = []; continue }
      if (!crossing) return
      car.retry = this.now + 0.12
      car.waiting ||= this.now
      if ((this.now - car.waiting > PATIENCE || crossing.way.edge.ring) && !car.claim.length) for (let s = next; s <= crossing.to; s++) car.claim.push(...this.cover(car, s, false))
      return
    }
  }

  // --- Life of a vehicle -------------------------------------------------------------------------------------------

  private retire(car: Car) {
    car.live = false
    for (const disc of [...car.held, ...car.body]) this.free(disc)
    car.held = []
    car.body = []
  }

  private spawn(car: Car, player: Player) {
    const stuck = this.cars.filter((o) => o.live && o.idle > 2)
    if (stuck.length > 8 && this.cars.filter((o) => o.live).length >= FEWEST) return // enough trouble out there already
    const { kind } = car, { spots } = this.routes[this.fleet.indexOf(kind)], early = this.now < this.opened + 1 // the street starts out busy, so at first they may appear in view
    for (let tries = 0; tries < 12; tries++) {
      const { way, s, x, z } = spots[Math.floor(this.random() * spots.length)], distance = Math.hypot(x - player.x, z - player.z)
      if (distance > FAR || distance < 22 || stuck.some((o) => Math.hypot(o.x - x, o.z - z) < 45)) continue
      this.sphere.center.set(x, 1, z)
      if (distance < SHY && !early && this.frustum.intersectsSphere(this.sphere)) continue
      const { edge } = way, lane = this.random(), off = this.offset(way, lane, kind.wide), spare = edge.half - kind.wide + 0.35, back = kind.base + STEP
      Object.assign(car, {
        way, lane, first: 0, px: [], py: [], pz: [], top: [], left: [], right: [], crossings: [], stops: [], before: null, idle: 0, retry: 0, waiting: 0, claim: [], blocker: null, behind: 0, passing: -1, fickle: 0, avoid: null,
        speed: 0, at: Math.ceil(back / STEP), end: Math.ceil(back / STEP),
      })
      this.append(car, this.lanePath(way, off, s - back, edge.length - edge.inset[way.forward ? 1 : 0]), LIMIT[edge.rank] * kind.pace, spare - off, spare + off, (t) => this.level(way, s - back + (edge.length - edge.inset[way.forward ? 1 : 0] - s + back) * t))
      this.watch(car, way, 0, s)
      this.plan(car)
      if (car.crossings[0]?.from < car.at + 4 || car.stops[0]?.at < car.at + 5 || this.taken(car, car.at, true) || this.take(car, car.at + 1, car.at + 4, 0)) continue
      this.reserve(car, car.at, true)
      car.live = true
      this.advance(car, Infinity)
      car.speed = Math.min(LIMIT[edge.rank] * 0.6, Math.sqrt(2 * BRAKE * Math.max(0, (car.end - car.at) * STEP - 0.5)))
      Object.assign(car, this.pose(car, car.at))
      return
    }
  }

  private visible(car: Car) {
    this.sphere.center.set(car.x, 1, car.z)
    return this.frustum.intersectsSphere(this.sphere)
  }

  /** The last path point up to `to` where the vehicle is still clear of the player, or Infinity. */
  private playerAhead(car: Car, player: Player, to: number, tight: boolean) {
    if (Math.hypot(player.x - car.x, player.z - car.z) > 60 || Math.abs((player.y ?? 0) - car.y) > APART) return Infinity
    const { span,radius } = handling[player.kind ?? 'tuktuk']
    const dx = Math.sin(player.heading), dz = -Math.cos(player.heading), along = Math.cos(player.heading - car.heading), r = car.kind.wide + radius + (tight ? 0.1 : 0.2)
    const zone = [player.x + dx * span, player.z + dz * span, player.x - dx * span, player.z - dz * span]
    for (let offset = -span+1.5; offset<span; offset+=1.5) zone.push(player.x+dx*offset,player.z+dz*offset)
    if (along > 0.5 && !tight) for (let d = 1.6; d <= CAMERA_ROOM; d += 1.2) zone.push(player.x - dx * d, player.z - dz * d)
    // Give way to a player who is about to cross.
    if (along < 0.5 && Math.abs(player.speed) > 1) for (let d = 1; d < player.speed * 1.3; d += 1.3) zone.push(player.x + dx * (span + d), player.z + dz * (span + d))
    for (let s = Math.floor(car.at) + 1; s <= to; s++) {
      const body = this.cover(car, s, false)
      for (let i = 0; i < zone.length; i += 2) for (let j = 0; j < body.length; j += 2) if ((zone[i] - body[j]) ** 2 + (zone[i + 1] - body[j + 1]) ** 2 < r * r) return s - 1
    }
    return Infinity
  }

  /** The player is queueing behind somebody, so there is nothing to overtake yet. */
  private queued({ x, z, heading }: Player) {
    const dx = Math.sin(heading), dz = -Math.cos(heading)
    return this.cars.some((o) => {
      const rx = o.x - x, rz = o.z - z, along = rx * dx + rz * dz
      return o.live && o.blocker && Math.cos(o.heading - heading) > 0.5 && along > 0 && along < 14 && Math.abs(rx * dz - rz * dx) < 2.4
    })
  }

  /** Swing out round a parked player if the road has room and nobody is using it. */
  private overtake(car: Car, player: Player) {
    const start = Math.floor(car.at), { px, pz, first, kind } = car, ramp = Math.ceil(6.5 / STEP)
    let near = start, best = Infinity
    for (let s = start; s < Math.min(start + 45, first + px.length - 40); s++) { const d = Math.hypot(px[s - first] - player.x, pz[s - first] - player.z); if (d < best) { best = d; near = s } }
    const normal = (s: number) => { const i = s - first, x = px[i + 1] - px[i - 1], z = pz[i + 1] - pz[i - 1], l = Math.hypot(x, z) || 1; return [z / l, -x / l] } // to the left
    const [nx, nz] = normal(near), side = (player.x - px[near - first]) * nx + (player.z - pz[near - first]) * nz
    const tail = Math.ceil((kind.long + kind.base / 2) / STEP), stop = near + tail + 2 + ramp
    const to = car.crossings.reduce((t, c) => (t > c.from && t < c.to ? c.to : t), stop + tail) // until the tail is back in line as well
    if (to > first + px.length - 8) return
    const level = (s: number) => { const ease = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k) }; return ease((s - start) / ramp) * ease((stop - s) / ramp) }
    const old = [px.slice(), pz.slice()], end = car.end
    const kerb = car.behind > 5 ? 0.8 : 0.3 // after a while even the kerb will do
    for (const berth of [1, 0.6, 0.35]) for (const shift of [side + kind.wide + 0.75 + berth, side - kind.wide - 0.75 - berth].sort((a, b) => Math.abs(a) - Math.abs(b))) {
      let room = true
      for (let s = start + 1; s < stop && room; s++) { const o = shift * level(s); room = o < car.left[s - first] + kerb && -o < car.right[s - first] + kerb }
      if (!room) continue
      for (const disc of car.held.splice(0)) this.free(disc)
      const way = Array.from({ length: stop - start }, (_, i) => normal(start + i))
      for (let s = start + 1; s < stop; s++) { const [ax, az] = way[s - start], o = shift * level(s); px[s - first] += ax * o; pz[s - first] += az * o }
      const clear = this.playerAhead(car, player, to, true) === Infinity, other = clear ? this.take(car, start + 1, to, 0) : null
      if (clear && !other) {
        car.waiting = 0
        car.claim = []
        for (let s = start; s < to; s++) car.top[s - first] = Math.min(car.top[s - first], 5)
        car.passing = to
        car.behind = 0
        return
      }
      if (clear) {
        car.blocker = other
        car.waiting ||= this.now - car.behind
        car.claim = []
        for (let s = start + 1; s <= to; s++) car.claim.push(...this.cover(car, s, false))
      }
      old[0].forEach((v, i) => (px[i] = v))
      old[1].forEach((v, i) => (pz[i] = v))
      for (let s = start + 1; s <= end; s++) this.reserve(car, s)
      car.end = end
      if (clear) return
    }
  }

  private drive(car: Car, dt: number, player: Player) {
    this.plan(car)
    if (car.passing >= 0 && car.at >= car.passing) car.passing = -1
    const passing = car.passing >= 0, berth = passing ? 0 : (BERTH + (car.kind.long > 3 ? 4 : 0)) / STEP, junction = car.crossings[0]
    const look = Math.max(car.end + berth, junction && junction.from < car.at + 45 ? junction.to : 0)
    let block = this.playerAhead(car, player, look, passing)
    for (const other of this.obstacles) block = Math.min(block, this.playerAhead(car, other, look, true))
    this.advance(car, block)
    const wall = block - berth, stop = Math.max(car.at, Math.min(car.end, wall))
    let limit = Math.sqrt(2 * BRAKE * Math.max(0, (stop - car.at) * STEP - 0.3))
    for (let s = Math.ceil(car.at), k = s - car.first; s < car.at + 34 && k < car.top.length; s++, k++) limit = Math.min(limit, Math.sqrt(car.top[k] ** 2 + 2 * BRAKE * (s - car.at) * STEP))
    limit *= 0.95 + 0.05 * Math.sin(car.index * 7 + this.now * 0.3)
    car.speed = Math.max(0, car.speed + Math.max(-8 * dt, Math.min(PULL * dt, limit - car.speed)))
    if (stop - car.at < 0.2) car.speed = 0

    const before = Math.floor(car.at)
    car.at = Math.max(car.at, Math.min(car.end, car.at + (car.speed * dt) / STEP)) // what it had reserved may just have been taken back
    const reached = Math.floor(car.at)
    if (reached !== before) {
      while (car.held.length && car.held[0].pose <= reached) this.free(car.held.shift()!)
      for (const disc of car.body.splice(0)) this.free(disc)
      this.reserve(car, reached, true)
      while (car.crossings.length && car.crossings[0].to < reached) car.crossings.shift()
      while (car.stops.length && car.stops[0].over < car.at) car.stops.shift()
    }
    Object.assign(car, this.pose(car, car.at))

    car.idle = car.speed < 0.3 ? car.idle + dt : 0
    car.behind = block < Math.max(car.at + 12 + berth, car.end >= (junction?.from ?? Infinity) ? junction!.to : 0) && Math.abs(player.speed) < 2 && car.speed < 0.5 ? car.behind + dt : 0
    if (car.behind > (this.queued(player) ? 8 : 1.5) && car.passing < 0 && this.now > car.retry) {
      car.retry = this.now + 0.25
      this.overtake(car, player)
    }
    // Also free abandoned queues past the visible spawn range. A distant
    // junction can still lie in the frustum even when buildings hide it.
    if (car.idle > 4 && (!this.visible(car) || (car.idle > 15 && Math.hypot(car.x - player.x, car.z - player.z) > SHY))) this.retire(car)
    else if ((car.behind > 3 ? !car.claim.length : car.idle > 12) && this.now > car.fickle) { car.fickle = this.now + (car.claim.length ? 20 : 4); this.replan(car) }
  }
}
