import type { Collision, Obstacle } from './Collision'

export interface Controls { throttle: number; steer: number; brake: boolean }

const MAX_SPEED = 15 // m/s, about 54 km/h
const MAX_REVERSE = 3.5
const ENGINE = 4.2
const BRAKE = 10
const DRAG = 0.9
const WHEELBASE = 2
const RADIUS = 0.75 // two circles, nose and tail, stand in for the 2.7 m body
const HALF_SPAN = 0.65
const SLACK = 0.01 // metres of overlap that count as touching
const PIVOT = 1.6 // rad/s, how fast it swivels on the spot when something is in the way
const BLOCKED = 0.6 // m/s, slower than this against an obstacle means it is not getting anywhere

const turnBetween = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

/** Kinematic three-wheeler. Heading 0 is north (-z) and grows clockwise. */
export class Vehicle {
  x = 0
  z = 0
  heading = 0
  speed = 0
  steer = 0
  collisions = 0
  lastHit: Obstacle | null = null
  braking = false
  /** Seconds for which the last obstacle still counts as touched. */
  private contact = 0
  /** Direction from the last obstacle to the vehicle, and which way it is swivelling clear (0 when it is not). */
  private away: [number, number] = [0, 0]
  private swivel = 0

  constructor(private readonly collision: Collision, private readonly bounds: { x0: number; z0: number; x1: number; z1: number }) {}

  teleport(x: number, z: number, heading = this.heading) {
    Object.assign(this, { x, z, heading, speed: 0, steer: 0, lastHit: null, contact: 0, swivel: 0 })
  }

  step(dt: number, input: Controls) {
    const { speed, heading } = this
    this.braking = input.brake || input.throttle * speed < -0.1
    if (this.braking) this.speed -= Math.sign(speed) * Math.min(Math.abs(speed), BRAKE * dt)
    else if (input.throttle > 0) this.speed += ENGINE * (1 - speed / MAX_SPEED) * dt
    else if (input.throttle < 0) this.speed = Math.max(-MAX_REVERSE, speed - ENGINE * 0.6 * dt)
    else this.speed -= Math.sign(speed) * Math.min(Math.abs(speed), DRAG * dt)

    const limit = 0.6 / (1 + Math.abs(this.speed) / 5) // tight at walking pace, calm at speed
    this.steer += (input.steer * limit - this.steer) * Math.min(1, dt * 7)
    this.heading += (this.speed / WHEELBASE) * Math.tan(this.steer) * dt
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
      const fx = Math.sin(this.heading) * HALF_SPAN, fz = -Math.cos(this.heading) * HALF_SPAN
      const ends = [[this.x + fx, this.z + fz], [this.x - fx, this.z - fz]]
      let clean = true
      for (const end of ends) {
        const h = this.collision.circle(end[0], end[1], RADIUS)
        if (!h || h.depth < SLACK) continue
        clean = false
        hit = true
        this.lastHit = h.what
        this.away = [h.nx, h.nz]
        end[0] += h.nx * h.depth
        end[1] += h.nz * h.depth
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
    const fx = Math.sin(heading) * HALF_SPAN, fz = -Math.cos(heading) * HALF_SPAN
    return Math.max(this.collision.circle(x + fx, z + fz, RADIUS)?.depth ?? 0, this.collision.circle(x - fx, z - fz, RADIUS)?.depth ?? 0)
  }
}
