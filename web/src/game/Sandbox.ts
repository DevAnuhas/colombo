import type { PerspectiveCamera, Scene } from 'three'
import { Collision } from '../ride/Collision'
import { Vehicle, type Controls } from '../ride/Vehicle'
import type { Traffic } from '../street/Traffic'
import type { SceneData } from '../street/scene'
import type { Fields } from '../world/surfaces'
import type { Manifest } from '../tiles/format'
import type { AssetRegistry } from '../render/AssetRegistry'
import { People } from '../render/People'
import { Vehicles } from '../render/Vehicles'
import { StreetLights } from '../render/StreetLights'
import { along, angle, bearing, distance, Roads, type Point } from './Roads'
import { handling, paint, type Car, type Kind } from './Handling'
import { Jobs } from './Jobs'
import { Police } from './Police'
import { Sound } from './Audio'
import { Pedestrians } from './Pedestrians'

type Parked = Car & { owned: boolean }
type Nearby = Traffic['positions'][number]

export class Sandbox {
  readonly player: Vehicle
  readonly sound = new Sound()
  readonly police: Police
  readonly jobs: Jobs
  readonly crowd: Pedestrians
  readonly roads: Roads
  private readonly people: People
  private readonly vehicles: Vehicles
  private readonly lights: StreetLights
  readonly parked: Parked[] = []
  private readonly previous = new Map<number, Nearby>()
  private color = paint
  kind: Kind | null = 'tuktuk'
  air = 0
  private vy = 0
  private stride = 0
  private honk = 0
  private pavement = 0
  private scooter = false
  private readonly bounds
  constructor(
    scene: Scene,
    data: SceneData,
    manifest: Manifest,
    private traffic: Traffic,
    private fields: Fields,
    private collision: Collision,
    assets: AssetRegistry,
  ) {
    const { x0, z0, n } = manifest.grid,
      span = n * manifest.tileSize
    this.bounds = { x0: x0 + 6, z0: z0 + 6, x1: x0 + span - 6, z1: 2562 }
    this.player = new Vehicle(collision, this.bounds, (x, z, near) => fields.rise(x, z, near))
    this.roads = new Roads(data)
    this.police = new Police(this.roads, collision)
    this.crowd = new Pedestrians(this.roads, collision, fields)
    this.jobs = new Jobs(this.roads, this.crowd)
    this.people = new People(scene, assets)
    this.vehicles = new Vehicles(scene, fields, assets)
    this.lights = new StreetLights(scene, data, fields)
  }
  get honking() {
    return this.honk > 0
  }
  get mode() {
    return this.kind ? 'driving' : 'onfoot'
  }
  get car(): Car | null {
    const { x, y, z, heading, speed, steer, braking } = this.player
    return this.kind ? { kind: this.kind, color: this.color, x, y, z, heading, speed, steer, braking } : null
  }
  /** With a seed, the same traffic and people turn up every time. */
  teleport(x: number, z: number, heading?: number, seed?: number) {
    this.air = this.vy = this.honk = this.pavement = 0
    const local = !this.kind && distance(this.player, { x, z }) < 250
    this.player.teleport(x, z, heading)
    if (local) return
    this.traffic.restart(seed)
    this.previous.clear()
    this.traffic.detailed.clear()
    this.collision.movers = []
    this.crowd.reset(seed)
    if (seed !== undefined) this.vehicles.rest()
    this.scooter = false
    this.parked.length = 0
  }
  reset() {
    this.kind = 'tuktuk'
    this.color = paint
    this.player.spec = handling.tuktuk
    this.jobs.cancel()
    this.police.reset()
  }
  horn() {
    if (this.kind) this.honk = 0.42
  }
  jump() {
    if (!this.kind && !this.air) this.vy = 4.85
  }

  /** On the same deck, or both on the ground. */
  private level(c: { y?: number }) {
    return Math.abs((c.y ?? 0) - this.player.y) < 2
  }
  private close() {
    const p = this.player
    const candidates = [...this.parked, ...this.police.patrols, ...this.traffic.positions]
    let best: (typeof candidates)[number] | undefined,
      gap = 2.55
    for (const c of candidates) {
      if (!this.level(c)) continue
      const spec = handling[c.kind],
        dx = p.x - c.x,
        dz = p.z - c.z
      const dot = dx * Math.sin(c.heading) - dz * Math.cos(c.heading)
      const d = distance(p, along(c, c.heading, Math.max(-spec.span, Math.min(spec.span, dot)))) - spec.radius
      if (d < gap && this.collision.clear(p.x, p.z, c.x, c.z) === 1) {
        gap = d
        best = c
      }
    }
    return best
  }
  interact() {
    const p = this.player,
      car = this.car
    if (car) {
      let exit: Point | undefined
      for (const end of [0, -p.spec.span, p.spec.span]) {
        for (const side of [-1, 1]) {
          const at = along(p, p.heading, end, side * (p.spec.radius + 0.92))
          if (this.collision.circle(at.x, at.z, 0.36, p.y) || this.collision.clear(p.x, p.z, at.x, at.z) < 1) continue
          exit = at
          break
        }
        if (exit) break
      }
      if (!exit) return this.jobs.notice('Both sides blocked')
      this.parked.push({ ...car, speed: 0, braking: false, owned: true })
      if (this.parked.length > 10) this.parked.shift()
      this.kind = null
      this.honk = 0
      p.teleport(exit.x, exit.z, p.heading, p.y)
      return
    }
    const c = this.close()
    if (!c) return this.jobs.notice('Move closer to a vehicle')
    if ('id' in c) this.traffic.claimVehicle(c.id)
    else if ('owned' in c) this.parked.splice(this.parked.indexOf(c), 1)
    else this.police.patrols.splice(this.police.patrols.indexOf(c), 1)
    if (!('owned' in c && c.owned)) this.police.report(true)
    this.kind = c.kind
    this.color = c.color
    p.spec = handling[c.kind]
    p.teleport(c.x, c.z, c.heading, c.y)
    this.air = this.vy = 0
    this.collision.movers = []
  }
  step(dt: number, input: Controls & { sprint: boolean }, yaw: number) {
    const p = this.player
    if (this.kind) {
      const hits = p.collisions,
        impact = Math.abs(p.speed)
      p.step(dt, input)
      if (p.collisions > hits && p.lastHit === 'traffic' && impact > 3.1) this.police.report()
      this.pavement = this.fields.height(p.x, p.z, p.y) > 0.08 && Math.abs(p.speed) > 2 ? this.pavement + dt : 0
      if (this.pavement > 0.36) this.police.report()
    } else {
      const moving = input.steer || input.throttle,
        h = yaw + Math.atan2(input.steer, input.throttle)
      if (moving) p.heading += angle(h, p.heading) * Math.min(1, dt * 13)
      p.speed = moving ? (input.sprint ? 5.9 : 2.15) : 0
      this.stride += p.speed * dt * (input.sprint ? 2.2 : 3.8)
      const next = along(p, h, p.speed * dt)
      for (let i = 0; i < 3; i++) {
        const hit = this.collision.circle(next.x, next.z, 0.315, p.y)
        if (!hit) break
        next.x += hit.nx * hit.depth
        next.z += hit.nz * hit.depth
      }
      p.x = Math.min(this.bounds.x1, Math.max(this.bounds.x0, next.x))
      p.z = Math.max(this.bounds.z0, next.z)
      p.y = this.fields.rise(p.x, p.z, p.y)
      this.vy -= dt * 11.5
      this.air = Math.max(0, this.air + this.vy * dt)
      if (!this.air) this.vy = 0
    }
    this.roads.constrain(p)
  }

  private placeScooter() {
    const p = this.player
    // Park a scooter within walking distance, on a clear patch by the kerb.
    for (const side of [1, -1])
      for (let d = 4; d < 14; d += 2)
        for (let s = 3; s <= 14; s++) {
          const at = along(p, p.heading, d, s * side)
          if (!this.fields.sidewalk(at.x, at.z) || this.collision.circle(at.x, at.z, 1) || this.collision.clear(p.x, p.z, at.x, at.z) < 1)
            continue
          this.parked.push({ ...at, owned: false, kind: 'scooter', color: '#1b7d9c', heading: p.heading, speed: 0, steer: 0, braking: false })
          return
        }
  }

  update(dt: number, now: number, camera: PerspectiveCamera, night: number) {
    const p = this.player,
      car = this.car,
      { traffic, police, vehicles, fields, people } = this
    if (!this.scooter) {
      this.placeScooter()
      this.scooter = true
    }
    this.honk -= dt
    this.jobs.update(dt, p, this.kind)
    traffic.obstacles = [...this.parked, ...police.patrols]
    traffic.detailed.clear()
    const nearby = traffic.positions
      .filter((c) => distance(c, p) < 24)
      .sort((a, b) => distance(a, p) - distance(b, p))
      .slice(0, 5)
    for (const c of nearby) traffic.detailed.add(c.id)
    traffic.update(dt, car ?? p, camera)
    const others = traffic.positions
    for (const c of others)
      if (traffic.detailed.has(c.id)) {
        const prev = this.previous.get(c.id) ?? c
        const steer = Math.atan((handling[c.kind].base * angle(c.heading, prev.heading)) / Math.max(0.1, c.speed * dt))
        vehicles.draw(c.id, { ...c, steer, braking: c.speed < prev.speed - 0.02 }, dt)
        this.previous.set(c.id, c)
      }
    if (car) vehicles.draw(-1, car, dt, true, car.kind === 'police', this.jobs.active === 'hustle' && !this.jobs.passenger)
    const solid = (c: Car, id: number, patrol: boolean) => {
      if (distance(p, c) > 300) return
      vehicles.draw(id, c, dt, patrol, patrol)
      const { span, radius } = handling[c.kind],
        n = Math.ceil(span / radius)
      for (let i = 0; i <= n; i++) {
        const q = along(c, c.heading, span * ((2 * i) / n - 1))
        if (this.level(c)) this.collision.movers.push(q.x, q.z, radius)
      }
    }
    this.parked.forEach((c, i) => solid(c, -10 - i, false))
    police.update(dt, p)
    for (const c of police.patrols) c.y = fields.rise(c.x, c.z, c.y)
    police.patrols.forEach((c, i) => solid(c, -30 - i, true))
    vehicles.finish()
    people.begin()
    if (!car)
      people.draw(
        0,
        { x: p.x, z: p.z, heading: p.heading, speed: p.speed, stride: this.stride },
        p.y + fields.height(p.x, p.z, p.y),
        dt,
        true,
        this.air,
      )
    const passenger = this.jobs.passenger
    if (passenger && distance(passenger, p) < 150)
      people.draw(
        76,
        { ...passenger, heading: bearing(passenger, p), speed: 0, stride: 0 },
        fields.rise(passenger.x, passenger.z) + fields.height(passenger.x, passenger.z),
        dt,
        true,
      )
    this.crowd.update(p, !!car && this.pavement > 0, this.honk > 0, dt, people)
    people.finish()
    this.lights.update(now, night, p, car, others, police.patrols, this.jobs.target, this.jobs.active === 'run')
    this.sound.update?.(this.sound.muted, car, this.honk > 0, police.stars > 0, p.x < 170 || p.z > 1740)
  }
}
