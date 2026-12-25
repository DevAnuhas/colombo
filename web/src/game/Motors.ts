/**
 * Every vehicle that is off the rails: the player's, parked ones, police, and traffic that somebody crashed into. They all
 * drive on the same tyres, shove each other about, take damage and, in the end, blow up.
 */
import type { Collision } from '../ride/Collision'
import { Vehicle, type Controls } from '../ride/Vehicle'
import type { Role } from '../render/wardrobe'
import type { Traffic } from '../street/Traffic'
import type { Fields } from '../world/surfaces'
import { handling, type Car, type Kind } from './Handling'
import { along, angle, bearing, distance, type Point, type Roads } from './Roads'

const STRIKE = 1.4 // m/s; traffic hit harder than this leaves its lane
const RESTITUTION = 0.12, SCRAPE = 0.28
const SMOKES = 0.35 // share of the health below which it smokes
const MOST = 26
const FUSE = 4.5 // seconds from the first flames to the bang

/** Whoever sits in it. `as` picks who that is, `id` tells them apart from everybody else. */
export interface Occupant { id: number; as: number; role: Role | 'officer' }
export type Errand = 'wait' | 'leave' | 'flee' | 'chase' | 'park'
export interface Pilot { errand: Errand; time: number; pace: number; path: Point[]; reroute: number; stuck: number; back: number; turn: number; goal: Point | null; /** Metres to the left of the middle of the road. */ keep: number; ram: boolean }

export const pilot = (errand: Errand, pace = 9): Pilot => ({ errand, pace, time: 0, path: [], reroute: 0, stuck: 0, back: 0, turn: 1, goal: null, keep: 1.9, ram: false })

const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))
const HANDBRAKE: Controls = { throttle: 0, steer: 0, brake: true }

export class Motor extends Vehicle {
  hp: number
  readonly full: number
  /** How far the front, the back, the left and the right side are pushed in, from 0 to 1. */
  readonly dents: [number, number, number, number] = [0, 0, 0, 0]
  driver: Occupant | null = null
  /** Picks the passengers, if there are any. */
  guests?: number
  pilot: Pilot | null = null
  /** The player has driven it, or a job is about it, so it stays where it is. */
  owned = false
  siren = false
  honk = 0
  /** Seconds until a burning one blows up. */
  fuse = Infinity
  wreck = false
  /** Seconds since the player knocked it about. */
  grudge = Infinity
  constructor(collision: Collision, bounds: Motors['bounds'], ground: Fields, readonly id: number, readonly kind: Kind, public color: string) {
    super(collision, bounds, (x, z, near) => ground.rise(x, z, near))
    this.spec = handling[kind]
    this.hp = this.full = 1000 * this.spec.tough
  }
  get car(): Car {
    const { kind, color, x, y, z, heading, speed, steer, braking } = this
    return { kind, color, x, y, z, heading, speed, steer, braking }
  }
  get pace() { return Math.hypot(this.speed, this.slip) }
  get smokes() { return !this.wreck && this.hp < this.full * SMOKES }
  /** The nearest place on its middle line. */
  spine(p: Point) {
    const dx = p.x - this.x, dz = p.z - this.z, sin = Math.sin(this.heading), cos = Math.cos(this.heading)
    return along(this, this.heading, clamp(dx * sin - dz * cos, this.spec.span))
  }
  /** From its side to a point. */
  gap(p: Point) { return distance(this.spine(p), p) - this.spec.radius }
  hurt(damage: number) {
    if (this.wreck) return
    this.hp -= damage
    if (this.hp <= 0 && this.fuse === Infinity) this.fuse = FUSE
  }
  /** Push the bodywork in where something hit it. */
  dent(at: Point, blow: number) {
    const dx = at.x - this.x, dz = at.z - this.z, sin = Math.sin(this.heading), cos = Math.cos(this.heading)
    const ahead = (dx * sin - dz * cos) / (this.spec.span + this.spec.radius), aside = (dx * cos + dz * sin) / this.spec.radius
    const side = Math.abs(ahead) > Math.abs(aside) * 0.8 ? (ahead > 0 ? 0 : 1) : aside < 0 ? 2 : 3
    this.dents[side] = Math.min(1, this.dents[side] + Math.max(0, blow - 1.5) * 0.05)
  }
}

/** `blow` is how much speed the harder hit one changed by, in m/s. Without `b` it was a wall. */
export interface Crash { a: Motor; b: Motor | null; blow: number; at: Point }

export class Motors {
  readonly list: Motor[] = []
  /** Traffic on its rails, as of the last frame. */
  others: Traffic['positions'] = []
  onCrash: (crash: Crash) => void = () => {}
  onBang: (motor: Motor) => void = () => {}
  private count = 0
  constructor(
    private readonly collision: Collision, private readonly bounds: { x0: number; z0: number; x1: number; z1: number },
    private readonly ground: Fields, private readonly roads: Roads, private readonly traffic: Traffic,
  ) {}

  add(kind: Kind, color: string, { x, y = 0, z, heading }: Point & { y?: number; heading: number }, speed = 0) {
    const motor = new Motor(this.collision, this.bounds, this.ground, ++this.count, kind, color)
    motor.teleport(x, z, heading, y)
    motor.speed = speed
    this.list.push(motor)
    return motor
  }
  remove(motor: Motor) {
    const i = this.list.indexOf(motor)
    if (i >= 0) this.list.splice(i, 1)
  }
  clear(keep?: Motor | null) {
    this.list.length = 0
    this.others = []
    if (keep) this.list.push(keep)
  }

  /** Take one of the traffic off its rails, with whoever drives it. */
  loosen(id: number) {
    const i = this.others.findIndex((c) => c.id === id)
    if (i < 0) return null
    const [c] = this.others.splice(i, 1), motor = this.add(c.kind, c.color, c, c.speed), as = 1000 + id * 20
    this.traffic.claimVehicle(id)
    motor.driver = { id: 40000 + motor.id * 20, as, role: c.kind === 'tuktuk' ? 'tuk' : 'wheel' }
    motor.guests = id
    motor.pilot = pilot('wait')
    return motor
  }

  step(dt: number, mine: Motor | null, input: Controls) {
    for (const m of this.list) {
      m.grudge += dt
      m.honk -= dt
      if (m.wreck) { if (m.pace > 0.05 || m.spin) m.step(dt, HANDBRAKE); continue }
      if (m.smokes && m.fuse === Infinity) m.hp -= dt * 4 // it only gets worse
      if (m.hp <= 0 && m.fuse === Infinity) m.fuse = FUSE
      if ((m.fuse -= dt) <= 0) { this.bang(m); continue }
      const controls = m === mine ? input : m.pilot && m.driver ? this.steer(m, m.pilot, dt) : HANDBRAKE
      if (controls === HANDBRAKE && m.pace < 0.02 && Math.abs(m.spin) < 0.02) { m.speed = m.slip = m.spin = 0; m.steer *= 0.9; m.braking = m.sliding = false; continue }
      m.step(dt, m.smokes && controls.throttle ? { ...controls, throttle: controls.throttle * 0.7 } : controls)
      if (m !== mine || !m.driver) this.roads.constrain(m)
      if (m.impact > 2.5) {
        const at = along(m, m.heading, m.end * (m.spec.span + m.spec.radius))
        m.hurt(4 * (m.impact - 2.5) ** 1.5)
        m.dent(at, m.impact)
        this.onCrash({ a: m, b: null, blow: m.impact, at })
      }
    }
    const { list } = this
    for (let i = 0; i < list.length; i++) {
      const a = list[i]
      for (let k = i + 1; k < list.length; k++) this.collide(a, list[k])
      if (a.pace < 0.3) continue
      for (const c of this.others) {
        const spec = handling[c.kind], reach = spec.span + spec.radius + a.spec.span + a.spec.radius
        if (Math.abs(c.x - a.x) < reach && Math.abs(c.z - a.z) < reach && Math.abs(c.y - a.y) < 2 && this.strike(a, c)) break
      }
    }
  }

  /** Where two vehicles touch: from b to a, how deep and where. */
  private touch(a: Point & { heading: number }, sa: Motor['spec'], b: Point & { heading: number }, sb: Motor['spec']) {
    // Closest points of two segments, each given by its middle, direction and half its length.
    const ux = Math.sin(a.heading), uz = -Math.cos(a.heading), vx = Math.sin(b.heading), vz = -Math.cos(b.heading)
    const wx = a.x - b.x, wz = a.z - b.z, uv = ux * vx + uz * vz, uw = ux * wx + uz * wz, vw = vx * wx + vz * wz, cross = 1 - uv * uv
    let s = cross < 0.02 ? clamp(-uw * 0.5, sa.span) : clamp((uv * vw - uw) / cross, sa.span)
    const t = clamp(uv * s + vw, sb.span)
    s = clamp(uv * t - uw, sa.span)
    const dx = wx + ux * s - vx * t, dz = wz + uz * s - vz * t, far = Math.hypot(dx, dz) || 1e-3, depth = sa.radius + sb.radius - far
    if (depth <= 0) return null
    const nx = dx / far, nz = dz / far, k = sb.radius - depth / 2
    return { nx, nz, depth, x: b.x + vx * t + nx * k, z: b.z + vz * t + nz * k }
  }

  private strike(a: Motor, c: Traffic['positions'][number]) {
    const hit = this.touch(a, a.spec, c, handling[c.kind])
    if (!hit) return false
    const closing = (Math.sin(c.heading) * c.speed - a.vx) * hit.nx + (-Math.cos(c.heading) * c.speed - a.vz) * hit.nz
    if (closing > STRIKE || hit.depth > 0.25) {
      const b = this.loosen(c.id)
      if (b) this.collide(a, b)
      return true
    }
    // Leaning on it does not move it.
    a.x += hit.nx * hit.depth
    a.z += hit.nz * hit.depth
    if (closing > 0) a.go(a.vx + hit.nx * closing, a.vz + hit.nz * closing)
    a.squeeze()
    return false
  }

  private collide(a: Motor, b: Motor) {
    const reach = a.spec.span + a.spec.radius + b.spec.span + b.spec.radius
    if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach || Math.abs(a.y - b.y) > 2) return
    const hit = this.touch(a, a.spec, b, b.spec)
    if (!hit) return
    const { nx, nz, depth } = hit, ma = a.spec.mass, mb = b.spec.mass, share = mb / (ma + mb)
    a.x += nx * depth * share
    a.z += nz * depth * share
    b.x -= nx * depth * (1 - share)
    b.z -= nz * depth * (1 - share)
    const ax = hit.x - a.x, az = hit.z - a.z, bx = hit.x - b.x, bz = hit.z - b.z
    const vx = a.vx - a.spin * az - b.vx + b.spin * bz, vz = a.vz + a.spin * ax - b.vz - b.spin * bx
    const closing = -(vx * nx + vz * nz)
    if (closing <= 0) {
      a.squeeze()
      b.squeeze()
      return
    }
    const inertia = ({ spec: { mass, radius, span } }: Motor) => (mass * (4 * (radius + span) ** 2 + 4 * radius * radius)) / 12
    const ia = inertia(a), ib = inertia(b), arm = (x: number, z: number, ux: number, uz: number) => x * uz - z * ux
    const na = arm(ax, az, nx, nz), nb = arm(bx, bz, nx, nz)
    const j = ((1 + RESTITUTION) * closing) / (1 / ma + 1 / mb + (na * na) / ia + (nb * nb) / ib)
    const tx = -nz, tz = nx, slide = vx * tx + vz * tz, ta = arm(ax, az, tx, tz), tb = arm(bx, bz, tx, tz)
    const f = clamp(-slide / (1 / ma + 1 / mb + (ta * ta) / ia + (tb * tb) / ib), j * SCRAPE)
    const jx = nx * j + tx * f, jz = nz * j + tz * f
    a.push(jx, jz, ax, az)
    b.push(-jx, -jz, bx, bz)
    a.squeeze()
    b.squeeze()
    const da = j / ma, db = j / mb, blow = Math.max(da, db)
    if (blow < 0.8) return
    for (const [m, dv] of [[a, da], [b, db]] as const) if (dv > 1.5) {
      m.hurt(4 * (dv - 1.5) ** 1.5)
      m.dent(hit, dv + 0.8)
    }
    this.onCrash({ a, b, blow, at: hit })
  }

  private bang(m: Motor) {
    m.wreck = true
    m.fuse = Infinity
    m.hp = 0
    m.siren = false
    m.color = '#17130f'
    m.dents.fill(1)
    this.onBang(m)
  }

  /** Throw everything near an explosion about. */
  blast(at: Motor, reach: number) {
    for (const c of [...this.others]) if (distance(c, at) < reach + 1) this.loosen(c.id)
    for (const m of this.list) {
      const far = distance(m, at)
      if (m === at || far > reach + 1) continue
      const h = bearing(at, m), force = (1 - far / (reach + 2)) * 9000, spot = m.spine(at)
      m.push(Math.sin(h) * force, -Math.cos(h) * force, spot.x - m.x, spot.z - m.z)
      m.hurt(900 * (1 - far / (reach + 2)))
      m.dent(at, 10)
    }
  }

  // --- Drivers -----------------------------------------------------------------------------------------------------

  /** Somewhere down the road to drive off to. */
  private away(m: Motor): Point {
    let best: Point = along(m, m.heading, 200), score = -Infinity
    for (let i = 0; i < 24; i++) {
      const line = this.roads.segments[Math.floor(Math.random() * this.roads.segments.length)], far = distance(line.a, m)
      const s = Math.cos(angle(bearing(m, line.a), m.heading)) * 200 - Math.abs(far - 350)
      if (s > score) { score = s; best = line.a }
    }
    return best
  }

  private steer(m: Motor, p: Pilot, dt: number): Controls {
    p.time += dt
    if (p.errand === 'wait') return HANDBRAKE
    if (p.errand === 'park' && m.pace < 0.5) return HANDBRAKE
    if (p.back > 0) {
      p.back -= dt
      return { throttle: -1, steer: p.turn, brake: false }
    }
    if (p.errand === 'leave' || p.errand === 'flee') p.goal ??= this.away(m)
    const goal = p.goal
    if (!goal || p.errand === 'park') return HANDBRAKE
    const far = distance(m, goal), straight = far < 40 && this.collision.clear(m.x, m.z, goal.x, goal.z) === 1
    if ((p.reroute -= dt) <= 0) {
      p.path = straight ? [] : this.roads.route(m, goal, p.errand !== 'leave')
      p.reroute = p.errand === 'chase' ? 0.9 + Math.random() * 0.4 : 30
    }
    const speed = Math.abs(m.speed), look = 6 + speed * 0.55
    while (p.path.length > 1 && (distance(p.path[0], m) < look || distance(p.path[1], m) < distance(p.path[0], p.path[1]))) p.path.shift()
    if (!p.path.length && far < 12 && p.errand !== 'chase') { p.goal = null; p.reroute = 0 }
    const [next, after] = p.path, aim = next ? (after ? along(next, bearing(next, after), 0, -p.keep) : next) : goal
    const turn = angle(bearing(m, aim), m.heading), bend = next && after ? Math.abs(angle(bearing(next, after), bearing(m, next))) : 0
    let want = p.pace / (1 + Math.abs(turn) * 2.2 + bend * Math.max(0, 1.4 - distance(next ?? m, m) / 22) * 1.6)
    if (p.errand === 'chase' && !next) want = Math.min(want, p.ram ? Infinity : Math.max(0, (far - 4) * 1.1))
    // Do not drive into whoever is ahead, unless that is the point.
    const stop = m.spec.span + m.spec.radius + 1.5 + speed * 0.75
    let blocked = false
    for (const o of [...this.list, ...this.others]) {
      if (o === m || (p.ram && distance(o, goal) < 3)) continue
      const dx = o.x - m.x, dz = o.z - m.z, ahead = dx * Math.sin(m.heading) - dz * Math.cos(m.heading), aside = dx * Math.cos(m.heading) + dz * Math.sin(m.heading), spec = handling[o.kind]
      if (ahead < 1 || ahead > stop + spec.span + spec.radius || Math.abs(aside) > m.spec.radius + spec.radius + 0.35) continue
      blocked = true
      const theirs = Math.max(0, Math.cos(o.heading - m.heading)) * Math.abs(o.speed)
      want = Math.min(want, p.errand === 'leave' ? theirs : theirs + 5)
      if (p.errand !== 'leave') p.keep += Math.sign(aside || 1) * dt * 4 // swing out round it
    }
    if (!blocked) p.keep += ((p.errand === 'leave' ? 1.9 : 0.6) - p.keep) * Math.min(1, dt)
    p.keep = clamp(p.keep, 4)
    if (speed < 0.8 && want > 2) p.stuck += dt
    else p.stuck = Math.max(0, p.stuck - dt * 2)
    if (p.stuck > (blocked && p.errand === 'leave' ? 5 : 1.1)) {
      p.stuck = 0
      p.back = 0.9 + Math.random() * 0.7
      p.turn = -Math.sign(turn) || (Math.random() < 0.5 ? 1 : -1)
      p.reroute = 0
    }
    if (Math.abs(turn) > 2.2 && speed < 6) { // facing the wrong way: turn round in the road
      if (this.collision.circle(m.x + Math.sin(m.heading) * (m.spec.span + 2), m.z - Math.cos(m.heading) * (m.spec.span + 2), m.spec.radius, m.y)) { p.back = 1; p.turn = -Math.sign(turn) }
      want = 4
    }
    const curve = Math.atan((2 * m.spec.base * Math.sin(turn)) / Math.max(4, Math.min(look, distance(m, aim)))), limit = m.spec.lock / (1 + speed / (m.spec.base * 3))
    return { throttle: want > m.speed + 0.4 ? Math.min(1, (want - m.speed) * 0.4 + 0.25) : want < m.speed - 1.2 ? -1 : 0, steer: clamp(Math.abs(turn) > 1.6 ? Math.sign(turn) * 9 : curve / limit, 1), brake: false }
  }

  /** Clear up what nobody is looking at. */
  tidy(player: Point, seen: (p: Point) => boolean, mine: Motor | null) {
    const spare = this.list.length - MOST
    let extra = spare > 0 ? this.list.filter((m) => m !== mine && !m.siren && !(m.owned && distance(m, player) < 60) && !seen(m)).sort((a, b) => distance(b, player) - distance(a, player)).slice(0, spare) : []
    extra = [...extra, ...this.list.filter((m) => m !== mine && !m.owned && !m.siren && (distance(m, player) > 280 || (m.driver && m.pilot?.errand !== 'wait' && distance(m, player) > 110 && !seen(m))))]
    for (const m of extra) this.remove(m)
  }
}
