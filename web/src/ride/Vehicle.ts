import { handling, type Spec } from '../game/Handling'
import type { Collision, Obstacle } from './Collision'

export interface Controls { throttle: number; steer: number; brake: boolean }

const SLACK = 0.01 // metres of overlap that count as touching
const PIVOT = 1.6 // rad/s, how fast it swivels on the spot when something is in the way
const BLOCKED = 0.6 // m/s, slower than this against an obstacle means it is not getting anywhere

const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

/** Kinematic bicycle model. Heading 0 is north (-z) and grows clockwise. */
export class Vehicle {
  x = 0
  z = 0
  /** Height of the bridge or flyover it is on. */
  y = 0
  heading = 0
  speed = 0
  steer = 0
  collisions = 0
  lastHit: Obstacle | null = null
  braking = false
  spec: Spec = handling.tuktuk
  /** Seconds for which the last obstacle still counts as touched. */
  private contact = 0
  /** Direction from the last obstacle to the vehicle, and which way it is swivelling clear (0 when it is not). */
  private away: [number, number] = [0, 0]
  private swivel = 0

  constructor(
    private readonly collision: Collision, private readonly bounds: { x0: number; z0: number; x1: number; z1: number },
    private readonly rise: (x: number, z: number, near: number) => number = () => 0,
  ) {}

  teleport(x: number, z: number, heading = this.heading, y = 0) {
    Object.assign(this, { x, z, heading, y: this.rise(x, z, y), speed: 0, steer: 0, braking: false, lastHit: null, contact: 0, swivel: 0 })
  }

  step(dt: number, input: Controls) {
    const { speed, heading } = this
    const { force, mass, base, max, lock } = this.spec
    const acceleration = force / mass
    this.braking = input.brake || input.throttle * speed < -0.1
    if (this.braking) this.speed -= Math.sign(speed) * Math.min(Math.abs(speed), Math.max(6.5, 10.2 - mass / 2500) * dt)
    else if (input.throttle > 0) this.speed += acceleration * (1 - speed / max) * dt
    else if (input.throttle < 0) this.speed = Math.max(-3.5, speed - acceleration * 0.6 * dt)
    else this.speed -= Math.sign(speed) * Math.min(Math.abs(speed), 0.9 * dt)

    const limit = lock / (1 + Math.abs(this.speed) / (base * 2.5)) // tight at walking pace, calm at speed
    this.steer += (input.steer * limit - this.steer) * Math.min(1, dt * 7)
    this.heading += (this.speed / base) * Math.tan(this.steer) * dt
    if (this.contact > 0 && input.throttle && Math.abs(speed) < BLOCKED) this.heading += this.clearing(input) * PIVOT * dt
    else if (this.contact <= 0) this.swivel = 0

    const from = { x: this.x, z: this.z, heading }
    this.x += Math.sin(this.heading) * this.speed * dt
    this.z -= Math.cos(this.heading) * this.speed * dt
    const hit = this.resolve(from)
    if (hit) {
      // What is left of the speed is what got through: all of it along a wall, none of it straight into one.
      const dx = this.x - from.x, dz = this.z - from.z, onward = (dx * Math.sin(this.heading) - dz * Math.cos(this.heading)) * this.speed > 0
      this.speed = Math.sign(this.speed) * Math.min(Math.abs(this.speed), onward ? Math.hypot(dx, dz) / dt : 0)
      if (this.contact <= 0) this.collisions++
    }
    this.contact = hit ? 0.3 : this.contact - dt
    this.y = this.rise(this.x, this.z, this.y)
  }

  /** Which way to swivel to get past whatever is in the way: where the driver steers, else the shorter way round. */
  private clearing({ throttle, steer }: Controls) {
    if (steer) this.swivel = Math.sign(steer * throttle)
    // Sticking to one direction gets it out of corners, where the walls take turns pushing.
    else this.swivel ||= Math.sign(throttle * (Math.sin(this.heading) * this.away[1] + Math.cos(this.heading) * this.away[0])) || 1
    return this.swivel
  }

  /**
   * Push the body out of everything it overlaps. Nose and tail move separately but stay the same distance apart, so a
   * glancing hit turns it along the wall. Where there is no room at all it stays where it came from.
   */
  private resolve(from: { x: number; z: number; heading: number }) {
    const { bounds } = this
    let hit = false
    for (let pass = 0; pass < 10; pass++) {
      const fx = Math.sin(this.heading) * this.spec.span, fz = -Math.cos(this.heading) * this.spec.span
      const ends = [[this.x + fx, this.z + fz], [this.x - fx, this.z - fz]]
      let clean = true
      for (const end of ends) {
        const h = this.collision.circle(end[0], end[1], this.spec.radius, this.y)
        if (!h || h.depth < SLACK) continue
        clean = false
        hit = true
        this.lastHit = h.what
        this.away = [h.nx, h.nz]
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
        this.lastHit = h.what
        this.away = [h.nx, h.nz]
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
      this.away = [Math.sign(x - this.x), Math.sign(z - this.z)]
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
