import type { Collision } from '../ride/Collision'
import type { Player } from '../street/Traffic'
import { along, angle, bearing, distance, type Point, type Roads } from './Roads'
import type { Car } from './Handling'

export interface Patrol extends Car {
  path: Point[]
  reroute: number
  sees: boolean
}
export const radarRange = 78,
  radarHalfAngle = Math.PI * 0.31

export class Police {
  stars = 0
  clearIn = 0
  visible = false
  readonly patrols: Patrol[] = []
  private lastKnown?: Player
  private cooldown = 0
  private backup = 0
  constructor(
    private roads: Roads,
    private collision: Collision,
  ) {}

  reset() {
    this.lastKnown = undefined
    this.patrols.length = 0
    this.clearIn = this.stars = this.cooldown = this.backup = 0
    this.visible = false
  }
  report(theft = false) {
    if (!theft && this.cooldown > 0) return
    this.lastKnown = undefined // a fresh incident tells dispatch where to look
    this.cooldown = 2.5
    this.stars = Math.min(3, this.stars + 1)
    this.clearIn = 9 + this.stars * 3
  }
  private dispatch(p: Player) {
    const n = this.patrols.length
    const aim = along(p, p.heading, n % 2 ? 50 : -38, n > 1 ? 36 : 0)
    const candidates = this.roads.segments.filter((l) => distance(p, l.a) < 220 + l.length)
    let score = Infinity,
      spawn: Point | undefined
    for (const line of candidates) {
      const t = (aim.x - line.a.x) * Math.sin(line.heading) - (aim.z - line.a.z) * Math.cos(line.heading)
      const at = along(line.a, line.heading, Math.max(0, Math.min(line.length, t)))
      const d = distance(aim, at)
      if (d >= score || distance(at, p) < 22 || this.collision.circle(at.x, at.z, 1) || this.patrols.some((o) => distance(o, at) < 6)) continue
      spawn = at
      score = d
    }
    if (spawn)
      this.patrols.push({
        ...spawn,
        kind: 'police',
        color: '#edf3f6',
        heading: bearing(spawn, p),
        speed: 5,
        steer: 0,
        braking: false,
        path: [],
        reroute: 0,
        sees: false,
      })
  }
  update(dt: number, p: Player) {
    this.cooldown -= dt
    if (!this.stars) return
    // Patrols can share sightings, but do not track a hidden player through walls.
    this.visible = false
    for (const car of this.patrols) {
      const d = distance(car, p)
      car.sees =
        d < radarRange &&
        (d < 11 || Math.abs(angle(bearing(car, p), car.heading)) < radarHalfAngle) &&
        this.collision.clear(car.x, car.z, p.x, p.z) === 1
      this.visible ||= car.sees
    }
    if (this.visible || !this.lastKnown) this.lastKnown = { x: p.x, z: p.z, heading: p.heading, speed: p.speed }
    const sighting = this.lastKnown
    if (this.patrols.length < this.stars && (this.backup -= dt) <= 0) {
      this.dispatch(sighting)
      this.backup = 1.5
    }
    for (const [i, car] of this.patrols.entries()) {
      const d = distance(car, p)
      const clear = distance(car, sighting) < 32 && this.collision.clear(car.x, car.z, sighting.x, sighting.z) === 1
      // The first one follows. Reinforcements aim ahead and come in from opposite sides.
      const target = along(sighting, sighting.heading, i ? Math.max(4, sighting.speed * 0.65) : -2, i ? (i === 1 ? -2.3 : 2.3) : 0)
      if ((car.reroute -= dt) <= 0) {
        car.path = clear ? [] : this.roads.route(car, sighting, true)
        car.reroute = 0.8
      }
      while (car.path.length && distance(car.path[0], car) < 6) car.path.shift()
      const goal = clear ? target : (car.path[0] ?? target)
      const turn = angle(bearing(car, goal), car.heading)
      car.steer = Math.max(-0.56, Math.min(0.56, turn))
      car.heading += Math.max(-2.1 * dt, Math.min(2.1 * dt, turn))
      const desired = Math.min(14 + this.stars * 3, distance(goal, car) * 1.5, d < 4 ? 0 : 25) / (1 + Math.abs(turn))
      car.braking = car.speed > desired + 0.4
      car.speed += Math.max(-12 * dt, Math.min(6 * dt, desired - car.speed))
      const next = along(car, car.heading, car.speed * dt)
      if (distance(next, p) < 2.9 || this.patrols.some((o) => o !== car && distance(o, next) < 2.6)) car.speed = 0
      else if (this.collision.circle(next.x, next.z, 0.7, car.y)) {
        car.heading += 2.5 * dt
        car.speed *= 0.84
        car.reroute = 0
      } else Object.assign(car, next)
      this.roads.constrain(car)
    }
    if (this.visible) this.clearIn = 9 + this.stars * 3
    else if ((this.clearIn -= dt) <= 0) this.reset()
  }
}
