/** Ambient vehicles on the road graph: they keep left, queue, brake for the player and recycle out of sight. */
import { Color, Frustum, InstancedMesh, Matrix4, Sphere, Vector3, type PerspectiveCamera, type Scene } from 'three'
import type { Collision } from '../ride/Collision'
import { contactShade, modelMaterial } from '../world/model'
import { random } from '../world/plants'
import { place } from '../world/Scatter'
import { createFleet, type Kind } from './fleet'
import type { SceneData } from './scene'

const FAR = 250, GONE = 330, SHY = 170 // metres from the player: farthest spawn, recycling distance, and how far away a spawn in plain sight goes unnoticed
const LIMIT = [6.5, 9.5, 12] // m/s by road rank
const LANE = 3.1
const CAMERA_ROOM = 9

interface Edge { a: number; b: number; oneway: boolean; rank: number; half: number; pts: Float32Array; at: Float32Array; length: number }
interface Car {
  kind: Kind; index: number; live: boolean
  edge: Edge; forward: boolean; next: { edge: Edge; forward: boolean }; s: number; lane: number
  /** Front and rear axle. The rear one is towed, so long vehicles cut corners the way they should. */
  fx: number; fz: number; rx: number; rz: number
  heading: number; speed: number; stuck: number; patience: number
  /** Metres to the right of the lane while going round the player, and the seconds spent waiting behind them. */
  swerve: number; held: number
}

export class Traffic {
  private readonly edges: Edge[]
  private readonly exits = new Map<number, { edge: Edge; forward: boolean }[]>()
  private readonly cars: Car[] = []
  private readonly fleet = createFleet()
  private readonly meshes: InstancedMesh[][]
  private readonly spots: { edge: Edge; s: number; x: number; z: number }[] = []
  private readonly random = random(4)
  private readonly frustum = new Frustum()
  private readonly sphere = new Sphere(new Vector3(), 6)
  private readonly view = new Matrix4()
  private readonly p = { x: 0, z: 0, dx: 0, dz: 0 }

  constructor(scene: Scene, { roads }: SceneData, private readonly collision: Collision) {
    this.edges = roads.map(([a, b, oneway, rank, width, ...flat]) => {
      const pts = Float32Array.from(flat, (v) => v / 10), at = new Float32Array(pts.length / 2)
      for (let i = 1; i < at.length; i++) at[i] = at[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1])
      return { a, b, oneway: !!oneway, rank, half: width / 20, pts, at, length: at.at(-1)! }
    })
    const leave = (node: number, edge: Edge, forward: boolean) => { const list = this.exits.get(node); if (list) list.push({ edge, forward }); else this.exits.set(node, [{ edge, forward }]) }
    for (const edge of this.edges) {
      leave(edge.a, edge, true)
      if (!edge.oneway) leave(edge.b, edge, false)
      for (let s = 6; s < edge.length - 4; s += 18) { this.point(edge, true, s, 0); this.spots.push({ edge, s, x: this.p.x, z: this.p.z }) }
    }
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
        for (const body of parts.slice(0, 2)) body.setColorAt(index, new Color(kind.colors[(index * 3 + k) % kind.colors.length]))
        this.cars.push({ kind, index, live: false, speed: 0, stuck: 0, patience: 6 + this.random() * 5, swerve: 0, held: 0 } as Car)
      }
      return parts
    })
  }

  /** Where everybody is right now. */
  get positions() { return this.cars.filter((c) => c.live).map((c) => ({ x: (c.fx + c.rx) / 2, z: (c.fz + c.rz) / 2, speed: c.speed })) }

  update(dt: number, player: { x: number; z: number; heading: number; speed: number }, camera: PerspectiveCamera) {
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const step = Math.min(dt, 0.1), circles: number[] = []
    for (const car of this.cars) {
      if (car.live && Math.hypot(car.fx - player.x, car.fz - player.z) > GONE) car.live = false
      if (!car.live) this.spawn(car, player)
      if (car.live) this.drive(car, step, player)
    }
    const matrix = new Float32Array(16), nothing = new Float32Array(16)
    for (const car of this.cars) {
      const k = this.fleet.indexOf(car.kind), { kind } = car
      const x = (car.fx + car.rx) / 2, z = (car.fz + car.rz) / 2
      if (car.live) place(matrix, 0, x, 0, z, car.heading)
      const close = Math.hypot(x - camera.position.x, z - camera.position.z) < 35
      this.meshes[k].forEach((mesh, part) => (mesh.instanceMatrix.array as Float32Array).set(car.live && part !== (close ? 1 : 0) ? matrix : nothing, car.index * 16))
      if (!car.live || Math.hypot(x - player.x, z - player.z) > 14) continue
      const n = Math.max(2, Math.round(kind.long / kind.wide)), reach = kind.long - kind.wide
      for (let i = 0; i < n; i++) { const u = ((i / (n - 1)) * 2 - 1) * reach; circles.push(x + Math.sin(car.heading) * u, z - Math.cos(car.heading) * u, kind.wide) }
    }
    for (const mesh of this.meshes.flat()) mesh.instanceMatrix.needsUpdate = true
    this.collision.movers = circles
  }

  /** Lane point at distance s along an edge, `offset` metres left of its centreline seen in the direction of travel. */
  private point(edge: Edge, forward: boolean, s: number, offset: number) {
    const { pts, at, length } = edge, d = Math.min(length, Math.max(0, forward ? s : length - s)), p = this.p
    let i = 1
    while (i < at.length - 1 && at[i] < d) i++
    const ax = pts[i * 2 - 2], az = pts[i * 2 - 1], bx = pts[i * 2], bz = pts[i * 2 + 1], l = at[i] - at[i - 1] || 1, t = (d - at[i - 1]) / l, sign = forward ? 1 : -1
    p.dx = ((bx - ax) / l) * sign
    p.dz = ((bz - az) / l) * sign
    p.x = ax + (bx - ax) * t + p.dz * offset
    p.z = az + (bz - az) * t - p.dx * offset
    return p
  }

  private laneOffset(edge: Edge, lane: number, wide: number) {
    const room = edge.oneway ? edge.half * 2 : edge.half, lanes = Math.max(1, Math.floor(room / LANE)), k = Math.min(lanes - 1, Math.floor(lane * lanes))
    const from = edge.oneway ? -edge.half : 0
    return Math.min(from + ((k + 0.5) * room) / lanes, edge.half - wide - 0.25)
  }

  private choose(car: Car, edge: Edge, forward: boolean) {
    const node = forward ? edge.b : edge.a, { dx, dz } = this.point(edge, forward, edge.length, 0)
    let best = { edge, forward: !forward }, top = -Infinity
    for (const exit of this.exits.get(node) ?? []) {
      if (exit.edge === edge || exit.edge.rank < car.kind.rank) continue
      const p = this.point(exit.edge, exit.forward, 0, 0), straight = p.dx * dx + p.dz * dz
      if (straight < -0.6) continue
      const score = straight + exit.edge.rank * 0.35 + this.random() * 1.6
      if (score > top) { top = score; best = exit }
    }
    return top > -Infinity ? best : null
  }

  private spawn(car: Car, player: { x: number; z: number }) {
    for (let tries = 0; tries < 12; tries++) {
      const { edge, s, x, z } = this.spots[Math.floor(this.random() * this.spots.length)], distance = Math.hypot(x - player.x, z - player.z)
      if (distance > FAR || distance < 22 || edge.rank < car.kind.rank || edge.half < car.kind.wide + 0.6) continue
      this.sphere.center.set(x, 1, z)
      if (distance < SHY && this.ready && this.frustum.intersectsSphere(this.sphere)) continue
      const forward = edge.oneway || this.random() < 0.5, lane = this.random(), at = forward ? s : edge.length - s
      const p = this.point(edge, forward, at, this.laneOffset(edge, lane, car.kind.wide))
      if (this.cars.some((o) => o.live && Math.hypot((o.fx + o.rx) / 2 - p.x, (o.fz + o.rz) / 2 - p.z) < o.kind.long + car.kind.long + 5)) continue
      const next = this.choose(car, edge, forward), q = this.point(edge, forward, at, this.laneOffset(edge, lane, car.kind.wide))
      if (!next) continue
      Object.assign(car, {
        live: true, edge, forward, next, s: at, lane, fx: q.x + (q.dx * car.kind.base) / 2, fz: q.z + (q.dz * car.kind.base) / 2, rx: q.x - (q.dx * car.kind.base) / 2, rz: q.z - (q.dz * car.kind.base) / 2,
        heading: Math.atan2(q.dx, -q.dz), speed: LIMIT[edge.rank] * 0.6, stuck: 0, swerve: 0, held: 0,
      })
      return
    }
  }
  private visible(car: Car) {
    this.sphere.center.set(car.fx, 1, car.fz)
    return this.frustum.intersectsSphere(this.sphere)
  }

  /** The player is waiting behind somebody else, so there is nothing to overtake. */
  private queued({ x, z, heading }: { x: number; z: number; heading: number }) {
    const dx = Math.sin(heading), dz = -Math.cos(heading)
    return this.cars.some((o) => {
      const rx = o.rx - x, rz = o.rz - z, along = rx * dx + rz * dz
      // Somebody who is held up by the player does not count, or the two would wait for each other for ever.
      return o.live && !o.held && Math.cos(o.heading - heading) > 0.5 && along > 0 && along < 12 && Math.abs(rx * dz - rz * dx) < 2.4
    })
  }

  /** Going round a player who is parked in the lane, on whichever side leaves room. */
  private pass(car: Car, player: { x: number; z: number; heading: number; speed: number }, blocked: boolean, dt: number) {
    const dx = Math.sin(car.heading), dz = -Math.cos(car.heading), rx = player.x - car.fx, rz = player.z - car.fz, along = rx * dx + rz * dz
    car.held = blocked && player.speed < 2 ? car.held + dt : 0
    let want = car.swerve
    if (car.swerve && (along < -car.kind.base - 3 || Math.hypot(rx, rz) > 40)) want = 0
    else if (!car.swerve && car.held > (this.queued(player) ? 9 : 2.5)) {
      const left = rx * dz - rz * dx, lane = this.laneOffset(car.edge, car.lane, car.kind.wide), limit = car.edge.half - car.kind.wide + 0.3
      // A comfortable berth if the road has one, a tight squeeze if not.
      const option = [2.2, 1.7, 1.35].flatMap((room) => [car.kind.wide + room - left, -car.kind.wide - room - left].filter((s) => Math.abs(lane - s) < limit).sort((a, b) => Math.abs(a) - Math.abs(b)))[0]
      if (option !== undefined) want = option
      else if (car.held > 5 && !this.visible(car)) car.live = false // no way past: this one turned back
    }
    if (want !== car.swerve) car.swerve = want
  }
  /** Until the first full second has passed, vehicles may appear in view: the street starts out busy. */
  private get ready() { return this.age > 60 }
  private age = 0

  private drive(car: Car, dt: number, player: { x: number; z: number; heading: number; speed: number }) {
    if (car === this.cars[0]) this.age++
    const { kind } = car, ahead = 2.2 + kind.base * 0.55 + car.speed * 0.35
    let tx = 0, tz = 0
    for (let guard = 0; guard < 60; guard++) {
      const p = this.point(car.edge, car.forward, car.s, this.laneOffset(car.edge, car.lane, kind.wide) - car.swerve)
      tx = p.x
      tz = p.z
      if (Math.hypot(tx - car.fx, tz - car.fz) >= ahead) break
      car.s += 0.5
      if (car.s <= car.edge.length) continue
      const { edge, forward } = car.next, next = this.choose(car, edge, forward)
      if (!next) { car.live = false; return } // a dead end for this vehicle: it goes on somewhere else
      car.s = 0
      car.edge = edge
      car.forward = forward
      car.next = next
    }
    const aim = Math.atan2(tx - car.fx, -(tz - car.fz)), swing = Math.abs(Math.atan2(Math.sin(aim - car.heading), Math.cos(aim - car.heading)))
    let limit = LIMIT[car.edge.rank] * kind.pace * (1 - 0.72 * Math.min(1, swing / 0.9))
    limit *= 0.9 + 0.1 * Math.sin(car.index * 7 + car.s * 0.02)

    // Anything in the corridor ahead: keep a gap that grows with speed.
    const dx = Math.sin(car.heading), dz = -Math.cos(car.heading), nose = kind.long - kind.base / 2
    let gap = Infinity
    const see = (x: number, z: number, half: number, wide: number, theirs: number, crossing: boolean) => {
      const rx = x - car.fx, rz = z - car.fz, along = rx * dx + rz * dz, side = Math.abs(rx * dz - rz * dx)
      const turned = Math.abs(Math.sin(theirs - car.heading)), length = half * (1 - turned) + wide * turned, width = wide * (1 - turned) + half * turned
      if (along <= 0 || side > width + kind.wide + 0.25) return
      if (crossing && turned > 0.5 && along > 14) return
      gap = Math.min(gap, along - length - nose)
    }
    if (car.stuck >= 0) for (const o of this.cars) {
      if (o === car || !o.live || Math.abs(o.fx - car.fx) > 45 || Math.abs(o.fz - car.fz) > 45) continue
      if (Math.cos(o.heading - car.heading) < -0.4 && Math.abs(car.swerve) < 0.5) continue // oncoming traffic has its own lane
      if (Math.abs(Math.sin(o.heading - car.heading)) > 0.5 && this.cars.indexOf(o) > this.cars.indexOf(car)) continue // someone has to go first
      see((o.fx + o.rx) / 2, (o.fz + o.rz) / 2, o.kind.long, o.kind.wide, o.heading, true)
    }
    const others = gap
    // Whoever follows the player stays behind the chase camera too, or it would end up inside their cabin.
    const behind = Math.cos(player.heading - car.heading) > 0.5 ? CAMERA_ROOM / 2 : 0
    see(player.x - Math.sin(player.heading) * behind, player.z + Math.cos(player.heading) * behind, 1.35 + behind, 0.75, player.heading, false)
    const waiting = gap < others
    this.pass(car, player, waiting && gap < 8, dt)
    if (car.swerve) { gap = others; limit = Math.min(limit, 4) } // already steering clear of the player
    // Stop far enough behind the player to be able to pull out.
    limit = Math.min(limit, Math.max(0, (gap - (waiting && !car.swerve ? 4 : 1.4)) * 0.9))
    car.speed += Math.max(-9 * dt, Math.min(2.4 * dt, limit - car.speed))
    if (gap < 0.6) car.speed = 0
    // Negative while forcing a way out of a gridlock: having decided to go, keep going for three seconds.
    if (car.stuck < 0) car.stuck = Math.min(0, car.stuck + dt)
    else car.stuck = car.speed < 0.3 && others < 6 ? car.stuck + dt : Math.max(0, car.stuck - dt * 0.5)
    if (car.stuck > car.patience) car.stuck = -3
    if (car.stuck > 4 && !this.visible(car)) { car.live = false; return } // jams clear up behind your back

    // The front axle turns towards the target no faster than steering allows.
    const want = Math.atan2(Math.sin(aim - car.heading), Math.cos(aim - car.heading)), steer = car.heading + Math.max(-0.75, Math.min(0.75, want))
    car.fx += Math.sin(steer) * car.speed * dt
    car.fz -= Math.cos(steer) * car.speed * dt
    const bx = car.fx - car.rx, bz = car.fz - car.rz, l = Math.hypot(bx, bz) || 1
    car.rx = car.fx - (bx / l) * kind.base
    car.rz = car.fz - (bz / l) * kind.base
    car.heading = Math.atan2(bx, -bz)
  }
}
