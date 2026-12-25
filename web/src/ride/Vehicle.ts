import { handling, type Spec } from '../game/Handling'
import type { Collision, Obstacle } from './Collision'

/** `brake` is the handbrake. The foot brake is throttle against the way it rolls. */
export interface Controls { throttle: number; steer: number; brake: boolean }

const SLACK = 0.01 // metres of overlap that count as touching
const PIVOT = 1.6 // rad/s, how fast it swivels on the spot when something is in the way
const BLOCKED = 0.6 // m/s, slower than this against an obstacle means it is not getting anywhere
const G = 9.81
const REVERSE = 6 // m/s
const BOUNCE = 0.2 // how much of a hard knock against a wall comes back
const FIRM = 2.5 // m/s, softer knocks do not bounce at all

const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))
const towardsZero = (n: number, by: number) => Math.sign(n) * Math.max(0, Math.abs(n) - by)

/**
 * A rigid body on tyres. It goes where the wheels point as long as they grip; past that, or with the handbrake pulled, or
 * after a knock, it slides. Heading 0 is north (-z) and grows clockwise.
 */
export class Vehicle {
  x = 0
  z = 0
  /** Height of the bridge or flyover it is on. */
  y = 0
  heading = 0
  /** Metres per second forwards, and sideways to the right. */
  speed = 0
  slip = 0
  /** Radians per second, clockwise. */
  spin = 0
  steer = 0
  collisions = 0
  lastHit: Obstacle | null = null
  /** The hardest knock against a wall during the last step, in m/s, and where on the body: 1 front, -1 back. */
  impact = 0
  end = 0
  braking = false
  /** The tyres are screeching. */
  sliding = false
  spec: Spec = handling.tuktuk
  /** Seconds for which the last obstacle still counts as touched. */
  private contact = 0
  /** Seconds until the tyres have a hold of the road again after a knock. */
  private loose = 0
  /** Direction from the last obstacle to the vehicle, and which way it is swivelling clear (0 when it is not). */
  private away: [number, number] = [0, 0]
  private swivel = 0
  private readonly normals: [number, number][] = []

  constructor(
    protected readonly collision: Collision, protected readonly bounds: { x0: number; z0: number; x1: number; z1: number },
    protected readonly rise: (x: number, z: number, near: number) => number = () => 0,
  ) {}

  get vx() { return Math.sin(this.heading) * this.speed + Math.cos(this.heading) * this.slip }
  get vz() { return -Math.cos(this.heading) * this.speed + Math.sin(this.heading) * this.slip }
  /** Set the velocity in world directions. */
  go(vx: number, vz: number) {
    const sin = Math.sin(this.heading), cos = Math.cos(this.heading)
    this.speed = vx * sin - vz * cos
    this.slip = vx * cos + vz * sin
  }

  teleport(x: number, z: number, heading = this.heading, y = 0) {
    Object.assign(this, { x, z, heading, y: this.rise(x, z, y), speed: 0, slip: 0, spin: 0, steer: 0, braking: false, sliding: false, lastHit: null, impact: 0, contact: 0, loose: 0, swivel: 0 })
  }

  step(dt: number, input: Controls) {
    const { force, mass, base, max, lock, grip } = this.spec, { throttle } = input, rolling = this.speed, fast = Math.abs(rolling)
    const foot = throttle * rolling < -0.1, acceleration = force / mass
    this.braking = input.brake || foot
    if (foot) this.speed = towardsZero(rolling, Math.max(6.5, 10.2 - mass / 2500) * dt)
    else if (throttle > 0) this.speed += acceleration * (1 - rolling / max) * throttle * dt
    else if (throttle < 0) this.speed = Math.max(Math.min(rolling, -REVERSE), rolling + acceleration * 0.6 * throttle * dt)
    else this.speed = towardsZero(rolling, 1.5 * dt)
    const locked = input.brake && fast > 0.1
    if (locked) this.speed = towardsZero(this.speed, (throttle > 0 && fast > 5 ? 6 : 8.5) * dt)

    const limit = lock / (1 + fast / (base * 3)) // tight at walking pace, calm at speed
    this.steer += (input.steer * limit - this.steer) * Math.min(1, dt * 7)
    const drifts = locked && fast > 5.5 && Math.abs(this.steer) > 0.04
    const hold = grip * G * (drifts ? 0.34 : this.loose > 0 ? 0.5 : 1)
    const wish = (this.speed / base) * Math.tan(this.steer) * (drifts ? 1.9 : 1)
    const most = drifts ? 2.5 : hold / Math.max(3, fast)
    this.spin += (clamp(wish, most) - this.spin) * Math.min(1, dt * (this.loose > 0 ? 2.2 : drifts ? 5 : 11))
    this.loose = Math.max(0, this.loose - dt)

    const before = this.heading
    let turn = this.spin * dt
    if (this.contact > 0 && throttle && fast < BLOCKED) turn += this.clearing(input) * PIVOT * dt
    else if (this.contact <= 0) this.swivel = 0
    // It keeps moving the way it did while the nose turns; the tyres pull that round, as far as they hold.
    const { vx, vz } = this
    this.heading += turn
    this.go(vx, vz)
    this.slip = towardsZero(this.slip, hold * dt)
    this.sliding = Math.abs(this.slip) > 1.4 || drifts || (locked && fast > 7) || (throttle > 0.9 && acceleration > 6 && fast < 3 && !input.steer && mass > 500)

    const from = { x: this.x, z: this.z, heading: before }
    this.x += this.vx * dt
    this.z += this.vz * dt
    this.settle(dt, from)
    this.contact -= dt
  }

  /** Push it out of whatever it drove into, and let it feel the knock. */
  private settle(dt: number, from: { x: number; z: number; heading: number }) {
    this.impact = 0
    const { vx, vz, heading } = this
    if (this.resolve(from)) {
      let x = vx, z = vz
      for (const [nx, nz] of this.normals) {
        const into = -(x * nx + z * nz)
        if (into <= 0) continue
        const back = into * (into > FIRM ? 1 + BOUNCE : 1)
        x += nx * back
        z += nz * back
        this.impact = Math.max(this.impact, into)
      }
      // No faster than it really got, or it would build up speed against a corner.
      const got = Math.hypot(this.x - from.x, this.z - from.z) / dt + (this.impact > FIRM ? this.impact * BOUNCE : 0), now = Math.hypot(x, z)
      const share = now > got ? got / now : 1
      this.go(x * share, z * share)
      if (this.impact > 4) {
        this.spin = clamp(this.spin + turnBetween(this.heading, heading) / dt / 6, 2)
        this.loose = Math.min(0.7, this.impact * 0.04)
      }
      if (this.contact <= 0) this.collisions++
      this.contact = 0.3
    }
    this.y = this.rise(this.x, this.z, this.y)
  }

  /** Something else moved it: stay out of the walls, and stop pushing into them. */
  squeeze() {
    const { vx, vz } = this
    if (this.resolve({ x: this.x, z: this.z, heading: this.heading })) {
      let x = vx, z = vz
      for (const [nx, nz] of this.normals) {
        const into = Math.max(0, -(x * nx + z * nz))
        x += nx * into
        z += nz * into
      }
      this.go(x, z)
    }
    this.y = this.rise(this.x, this.z, this.y)
  }

  /** A blow of so many newton seconds, at a point `rx, rz` from the middle. */
  push(jx: number, jz: number, rx: number, rz: number) {
    const { mass, radius, span } = this.spec, long = 2 * (radius + span), { vx, vz } = this
    this.go(vx + jx / mass, vz + jz / mass)
    this.spin = clamp(this.spin + (rx * jz - rz * jx) / ((mass * (long * long + 4 * radius * radius)) / 12), 5)
    this.loose = Math.max(this.loose, Math.min(1.5, (Math.hypot(jx, jz) / mass) * 0.13))
  }

  /** Which way to swivel to get past whatever is in the way: where the driver steers, else the shorter way round. */
  private clearing({ throttle, steer }: Controls) {
    if (steer) this.swivel = Math.sign(steer * throttle)
    // Sticking to one direction gets it out of corners, where the walls take turns pushing.
    else this.swivel ||= Math.sign(throttle * (Math.sin(this.heading) * this.away[1] + Math.cos(this.heading) * this.away[0])) || 1
    return this.swivel
  }

  private touch(nx: number, nz: number, what: Obstacle, end: number) {
    this.lastHit = what
    this.away = [nx, nz]
    this.end = end
    if (!this.normals.some(([x, z]) => x * nx + z * nz > 0.95)) this.normals.push([nx, nz])
  }

  /**
   * Push the body out of everything it overlaps. Nose and tail move separately but stay the same distance apart, so a
   * glancing hit turns it along the wall. Where there is no room at all it stays where it came from.
   */
  private resolve(from: { x: number; z: number; heading: number }) {
    const { bounds } = this
    let hit = false
    this.normals.length = 0
    for (let pass = 0; pass < 10; pass++) {
      const fx = Math.sin(this.heading) * this.spec.span, fz = -Math.cos(this.heading) * this.spec.span
      const ends = [[this.x + fx, this.z + fz], [this.x - fx, this.z - fz]]
      let clean = true
      for (const [i, end] of ends.entries()) {
        const h = this.collision.circle(end[0], end[1], this.spec.radius, this.y)
        if (!h || h.depth < SLACK) continue
        clean = false
        hit = true
        this.touch(h.nx, h.nz, h.what, i ? -1 : 1)
        end[0] += h.nx * h.depth
        end[1] += h.nz * h.depth
      }
      // The middle of a long bus can hit a bollard with both axles clear.
      const slices = Math.ceil(this.spec.span / this.spec.radius)
      for (let i = 1; i < slices; i++) {
        const t = 2 * i / slices - 1
        const h = this.collision.circle(this.x + fx * t, this.z + fz * t, this.spec.radius, this.y)
        if (!h || h.depth < SLACK) continue
        clean = false
        hit = true
        this.touch(h.nx, h.nz, h.what, 0)
        for (const end of ends) { end[0] += h.nx * h.depth; end[1] += h.nz * h.depth }
      }
      if (clean) break
      const [[ax, az], [bx, bz]] = ends
      this.x = (ax + bx) / 2
      this.z = (az + bz) / 2
      this.heading += turnBetween(Math.atan2(ax - bx, bz - az), this.heading)
    }
    if (hit && this.overlap(this) > Math.max(SLACK * 2, this.overlap(from))) Object.assign(this, from)
    const x = Math.min(bounds.x1, Math.max(bounds.x0, this.x)), z = Math.min(bounds.z1, Math.max(bounds.z0, this.z))
    if (x !== this.x || z !== this.z) { // the edge of the map
      hit = true
      const l = Math.hypot(x - this.x, z - this.z)
      this.away = [(x - this.x) / l, (z - this.z) / l]
      this.normals.push(this.away)
      this.x = x
      this.z = z
    }
    return hit
  }

  private overlap({ x, z, heading }: { x: number; z: number; heading: number }) {
    const fx = Math.sin(heading) * this.spec.span, fz = -Math.cos(heading) * this.spec.span
    return Math.max(this.collision.circle(x + fx, z + fz, this.spec.radius, this.y)?.depth ?? 0, this.collision.circle(x - fx, z - fz, this.spec.radius, this.y)?.depth ?? 0)
  }
}
