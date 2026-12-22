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
  private touching = false

  constructor(private readonly collision: Collision, private readonly bounds: { x0: number; z0: number; x1: number; z1: number }) {}

  teleport(x: number, z: number, heading = this.heading) {
    Object.assign(this, { x, z, heading, speed: 0, steer: 0, lastHit: null })
  }

  step(dt: number, input: Controls) {
    const { speed } = this
    this.braking = input.brake || input.throttle * speed < -0.1
    if (this.braking) this.speed -= Math.sign(speed) * Math.min(Math.abs(speed), BRAKE * dt)
    else if (input.throttle > 0) this.speed += ENGINE * (1 - speed / MAX_SPEED) * dt
    else if (input.throttle < 0) this.speed = Math.max(-MAX_REVERSE, speed - ENGINE * 0.6 * dt)
    else this.speed -= Math.sign(speed) * Math.min(Math.abs(speed), DRAG * dt)

    const limit = 0.6 / (1 + Math.abs(this.speed) / 5) // tight at walking pace, calm at speed
    this.steer += (input.steer * limit - this.steer) * Math.min(1, dt * 7)
    this.heading += (this.speed / WHEELBASE) * Math.tan(this.steer) * dt
    this.x += Math.sin(this.heading) * this.speed * dt
    this.z -= Math.cos(this.heading) * this.speed * dt
    this.resolve()
    this.x = Math.min(this.bounds.x1, Math.max(this.bounds.x0, this.x))
    this.z = Math.min(this.bounds.z1, Math.max(this.bounds.z0, this.z))
  }

  private resolve() {
    let hit = false
    for (let pass = 0; pass < 3; pass++) {
      const fx = Math.sin(this.heading), fz = -Math.cos(this.heading)
      let clean = true
      for (const end of [HALF_SPAN, -HALF_SPAN]) {
        const h = this.collision.circle(this.x + fx * end, this.z + fz * end, RADIUS)
        if (!h) continue
        clean = false
        hit = true
        this.lastHit = h.what
        this.x += h.nx * h.depth
        this.z += h.nz * h.depth
        // Pushing one end turns the body along the wall instead of pinning it.
        this.heading += Math.sign(end) * (fx * h.nz - fz * h.nx) * h.depth * 0.5
        const into = -(fx * h.nx + fz * h.nz) * Math.sign(this.speed)
        if (into > 0) this.speed *= 1 - into * into
      }
      if (clean) break
    }
    if (hit && !this.touching) this.collisions++
    this.touching = hit
  }
}
