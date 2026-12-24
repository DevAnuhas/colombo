import type { Collision } from '../ride/Collision'
import type { People, Person } from '../render/People'
import { random } from '../world/plants'
import type { Fields } from '../world/surfaces'
import { along, angle, bearing, distance, type Point, type Roads, type Segment } from './Roads'

interface Walker extends Person {
  id: number
  line: Segment
  side: number
  sign: number
  wait: number
  panic: number
  pace: number
}

export class Pedestrians {
  readonly walkers: Walker[] = []
  // Keep a person's clothing and optional animation rig stable as other
  // walkers are recycled at the edge of the active area.
  private readonly slots = Array.from({ length: 72 }, (_, i) => 72 - i)
  private rand = random(12345)
  private nearby: Segment[] = []
  private anchor = { x: Infinity, z: Infinity }
  constructor(
    private roads: Roads,
    private collision: Collision,
    private ground: Fields,
  ) {}

  private valid(p: Point) {
    return (p.z > 1335 || this.ground.sidewalk(p.x, p.z)) && !this.collision.circle(p.x, p.z, 0.27)
  }
  reset(seed?: number) {
    while (this.walkers.length) this.slots.push(this.walkers.pop()!.id)
    if (seed !== undefined) {
      this.rand = random(seed)
      this.slots.sort((a, b) => b - a)
    }
    this.anchor.x = Infinity
  }

  /** A visible spot beside the pickup, even on a divided road. */
  waitingSpot(stop: Point, heading: number) {
    for (const turn of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2]) {
      for (let gap = 2.5; gap < 12; gap += 0.5)
        for (const sign of [-1, 1]) {
          const at = along(stop, heading + turn, 0, gap * sign)
          if (this.valid(at) && this.collision.clear(stop.x, stop.z, at.x, at.z) === 1) return at
        }
    }
    return stop
  }
  private spawn(player: Point) {
    for (let i = 0; i < 32 && this.nearby.length; i++) {
      const line = this.nearby[Math.floor(this.rand() ** 1.55 * this.nearby.length)]
      const sign = this.rand() > 0.5 ? 1 : -1,
        side = (this.rand() > 0.5 ? 1 : -1) * (line.half + 0.72 + this.rand() * 1.55)
      const p = along(line.a, line.heading, this.rand() * line.length, side)
      const d = distance(player, p)
      if (d < 6 || d > 215 || !this.valid(p) || this.walkers.some((w) => distance(p, w) < 2.4)) continue
      this.walkers.push({
        ...p,
        id: this.slots.pop()!,
        line,
        side,
        sign,
        wait: 0,
        panic: 0,
        pace: 1.05 + this.rand() * 0.65,
        heading: line.heading + (sign < 0 ? Math.PI : 0),
        speed: 0,
        stride: this.rand() * 6,
      })
      return
    }
  }
  private next(w: Walker) {
    const end = w.sign > 0 ? w.line.b : w.line.a
    const choices = this.nearby.filter((l) => l !== w.line && (l.a === end || l.b === end))
    const line = choices[Math.floor(this.rand() * choices.length)]
    if (line) {
      const sign = line.a === end ? 1 : -1
      w.side = Math.sign(w.side * w.sign * sign) * (line.half + 1.25)
      w.sign = sign
      w.line = line
    } else w.sign *= -1
    w.wait = w.panic > 0 ? 0 : 0.65 + this.rand() * 2.4
  }
  update(player: Point, danger: boolean, horn: boolean, dt: number, people: People) {
    if (distance(player, this.anchor) > 36) {
      this.anchor = { x: player.x, z: player.z }
      this.nearby = this.roads.segments
        .filter((l) => distance(l.a, player) < 280 + l.length && l.length > 11)
        .sort((a, b) => distance(a.a, player) - distance(b.a, player))
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      if (distance(player, this.walkers[i]) > 250) this.slots.push(this.walkers.splice(i, 1)[0].id)
    }
    for (let tries = 0; this.slots.length && tries < 90; tries++) this.spawn(player)
    this.walkers.forEach((w) => {
      const d = distance(w, player)
      if ((horn && d < 28) || (danger && d < 12)) {
        w.panic = 2.2
        w.wait = 0
        w.sign = Math.cos(bearing(player, w) - w.line.heading) > 0 ? 1 : -1
      }
      w.panic -= dt
      w.wait -= dt
      const { line, sign } = w
      const at = (w.x - line.a.x) * Math.sin(line.heading) - (w.z - line.a.z) * Math.cos(line.heading)
      if (w.wait <= 0 && (sign > 0 ? at >= line.length - 1 : at <= 1)) this.next(w)
      const aim = along(line.a, line.heading, at + sign * 2, w.side)
      const fleeing = w.panic > 0
      const h = fleeing && d < 7 ? bearing(player, w) : bearing(w, aim)
      w.heading += angle(h, w.heading) * Math.min(1, dt * 9)
      w.speed = w.wait > 0 ? 0 : fleeing ? 4.6 : w.pace
      const p = along(w, w.heading, w.speed * dt)
      if (w.speed && this.valid(p)) {
        Object.assign(w, p)
        w.stride += dt * (fleeing ? 12 : 5 * w.pace)
      } else if (w.speed) {
        w.speed = 0
        w.sign *= -1
        w.heading += Math.PI
        w.wait = 1 + this.rand()
      }
      if (d < 180) people.draw(w.id, w, this.ground.rise(w.x, w.z) + this.ground.height(w.x, w.z), dt, d < 26)
    })
  }
}
