import { MathUtils, Vector3, type PerspectiveCamera } from 'three'
import type { Collision } from '../ride/Collision'
import type { Ground } from './Handling'
import { angle, bearing, distance } from './Roads'
import type { Sandbox } from './Sandbox'

const REST = 1.5 // seconds without a look around before the camera swings back behind a vehicle
const ZOOMS = [1, 1.5, 0.74]
const dir = new Vector3(), eye = new Vector3()

/** The camera follows the player, and looks wherever the mouse or a finger turns it. */
export class Chase {
  yaw = 0
  /** Downwards, in radians. */
  pitch = 0.16
  /** Held to see what is behind. */
  behind = false
  private zoom = 0
  private idle = 9
  private reach = 1
  private aims = 0
  private widen = 0
  private clock = 0
  constructor(private camera: PerspectiveCamera, private collision: Collision, private ground: Ground) {}

  reset(h: number) {
    this.yaw = h
    this.pitch = 0.16
    this.reach = 1
    this.idle = 9
  }
  look(dx: number, dy: number) {
    this.yaw += dx
    this.pitch = MathUtils.clamp(this.pitch + dy, -0.75, 1.1)
    this.idle = 0
  }
  next() { this.zoom = (this.zoom + 1) % ZOOMS.length }

  /** Pull the sights towards whoever is nearest to them: thumbs are not mice. */
  assist(game: Sandbox) {
    let best = 0.42, to: { yaw: number; pitch: number } | null = null
    for (const who of game.folk.all()) {
      const far = distance(who, game.player), off = angle(bearing(game.player, who), this.yaw)
      if (far > 45 || far < 1 || who.hp <= 0 || who.mood === 'down' || this.collision.clear(game.player.x, game.player.z, who.x, who.z) < 1) continue
      const score = Math.abs(off) * (who.role === 'officer' || who.mood === 'fight' ? 0.5 : 1)
      if (score < best) { best = score; to = { yaw: this.yaw + off, pitch: Math.atan2(this.camera.position.y - who.y - 1.15, distance(this.camera.position, who)) } }
    }
    if (!to) return
    this.yaw += angle(to.yaw, this.yaw) * 0.6
    this.pitch += (to.pitch - this.pitch) * 0.6
    this.idle = 0
  }

  /** How much of the way back is clear of vehicles that stop behind somebody on foot. */
  private vehicles({ x, z }: { x: number; z: number }, dx: number, dz: number) {
    const { movers } = this.collision, long = Math.hypot(dx, dz)
    let free = 1
    for (let i = 0; i < movers.length; i += 3) {
      const mx = movers[i] - x, mz = movers[i + 1] - z, r = movers[i + 2] + 0.15, on = (mx * dx + mz * dz) / long, off2 = mx * mx + mz * mz - on * on
      if (on > 0 && off2 < r * r) free = Math.min(free, (on - Math.sqrt(r * r - off2)) / long)
    }
    return Math.max(0.4, free)
  }

  update(dt: number, game: Sandbox, fov: number) {
    const { camera, ground } = this, { ride, foot, player: p } = game, narrow = camera.aspect < 1
    this.idle += dt
    this.clock += dt
    this.aims += ((foot.aiming && !ride ? 1 : 0) - this.aims) * Math.min(1, dt * 12)
    const pace = ride ? ride.pace : Math.abs(foot.speed)
    if (game.over) {
      this.yaw += dt * 0.22
      this.pitch += (0.62 - this.pitch) * Math.min(1, dt * 1.2)
    } else if (ride && this.idle > REST && pace > 1.2) {
      // Behind the vehicle, but looking a little into a slide.
      const slide = ride.speed > 3 ? Math.atan2(ride.slip, ride.speed) * 0.45 : 0
      this.yaw += angle(ride.heading + slide, this.yaw) * Math.min(1, dt * 3.6)
      this.pitch += (0.16 - this.pitch) * Math.min(1, dt * 2)
    }
    const yaw = this.yaw + (this.behind ? Math.PI : 0), { aims } = this, k = ZOOMS[this.zoom]
    const long = ride ? (ride.spec.radius + ride.spec.span) * 1.25 + 3.7 : 3.5
    const back = ride ? (long * k + pace * 0.035) * (narrow ? 1.25 : 1) : MathUtils.lerp(long * k * (narrow ? 1.12 : 1), narrow ? 2.5 : 1.75, aims)
    const side = ride ? 0 : MathUtils.lerp(0.34, 0.56, aims) * (narrow ? 0.6 : 1), up = ride ? ride.spec.tall * 0.72 + 0.62 : MathUtils.lerp(1.58, 1.63, aims) - Math.min(0.75, foot.down > 0.9 ? 0.75 : 0)
    dir.set(Math.sin(yaw) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.cos(yaw) * Math.cos(this.pitch))
    const fx = p.x + Math.cos(yaw) * side, fz = p.z + Math.sin(yaw) * side, base = p.y + ground.height(p.x, p.z, p.y) * (ride ? 0 : 1) + game.air * 0.5
    const bx = -dir.x * back, bz = -dir.z * back
    let free = Math.max(0.12, this.collision.clear(p.x, p.z, fx + bx, fz + bz) - 0.07)
    if (!ride && base + up + this.pitch * back < p.y + 3) free = Math.min(free, this.vehicles(p, fx + bx - p.x, fz + bz - p.z))
    this.reach = free < this.reach ? free : this.reach + (free - this.reach) * Math.min(1, dt * 4)
    eye.set(p.x + (fx + bx - p.x) * this.reach, base + up - dir.y * back * this.reach, p.z + (fz + bz - p.z) * this.reach)
    eye.y = Math.max(eye.y, ground.rise(eye.x, eye.z, p.y) + ground.height(eye.x, eye.z, p.y) + 0.28)
    const shake = game.shake ** 2 * 0.32
    if (shake > 1e-4) {
      eye.x += Math.sin(this.clock * 61) * shake * 0.6
      eye.y += Math.sin(this.clock * 73 + 1) * shake
      eye.z += Math.sin(this.clock * 67 + 2) * shake * 0.6
    }
    camera.position.copy(eye)
    camera.lookAt(eye.x + dir.x, eye.y + dir.y, eye.z + dir.z)
    if (shake > 1e-4) camera.rotateZ(Math.sin(this.clock * 47) * shake * 0.05)
    this.widen += ((ride ? Math.min(13, pace * 0.36) : foot.speed > 5 ? 4 : 0) - this.widen) * Math.min(1, dt * 3)
    const wide = fov + this.widen - aims * 14
    if (Math.abs(camera.fov - wide) > 0.02) {
      camera.fov = wide
      camera.updateProjectionMatrix()
    }
    game.sights.from.copy(eye)
    game.sights.dir.copy(dir)
  }
}
