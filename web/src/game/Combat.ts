/** Shots, fists and explosions: what they hit and what that does. */
import { Vector3 } from 'three'
import type { Effects } from '../render/Effects'
import type { Collision } from '../ride/Collision'
import type { Fields } from '../world/surfaces'
import type { Sound } from './Audio'
import { REACH, type Folk, type Person } from './Folk'
import { handling } from './Handling'
import type { Motor, Motors } from './Motors'
import { angle, bearing, distance, type Point } from './Roads'

const RANGE = 120, BLAST = 7
type Traffic = Motors['others'][number]
export interface Mark { t: number; person?: Person; motor?: Motor; traffic?: Traffic; wall?: boolean }

const at = new Vector3()

export class Combat {
  constructor(private collision: Collision, private ground: Fields, private motors: Motors, private folk: Folk, private effects: Effects, private sound: Sound) {}

  /** The first thing on a line. `skip` is whoever shoots, or what they sit in. */
  ray(from: Vector3, dir: Vector3, skip: unknown, near = 0): Mark {
    const flat = Math.hypot(dir.x, dir.z) || 1e-6, mark: Mark = { t: RANGE }
    const wall = this.collision.clear(from.x, from.z, from.x + dir.x * RANGE, from.z + dir.z * RANGE)
    if (wall < 1) { mark.t = wall * RANGE; mark.wall = true }
    if (dir.y < -1e-3) {
      const t = (this.ground.rise(from.x, from.z, from.y - 1.5) - from.y) / dir.y
      if (t < mark.t && t > 0) { mark.t = t; mark.wall = true }
    }
    for (const who of this.folk.all()) {
      if (who === skip) continue
      const t = ((who.x - from.x) * dir.x + (who.z - from.z) * dir.z) / (flat * flat)
      if (t < near || t > mark.t) continue
      const aside = Math.hypot(from.x + dir.x * t - who.x, from.z + dir.z * t - who.z), y = from.y + dir.y * t - who.y - this.ground.height(who.x, who.z, who.y), lies = who.mood === 'down'
      if (aside < (lies ? 0.7 : 0.33) && y > -0.1 && y < (lies ? 0.45 : who.mood === 'cower' ? 1.15 : 1.78)) Object.assign(mark, { t, person: who, motor: undefined, traffic: undefined, wall: false })
    }
    const box = (c: Point & { y: number; heading: number }, { span, radius, tall }: { span: number; radius: number; tall: number }) => {
      const sin = Math.sin(c.heading), cos = Math.cos(c.heading), dx = from.x - c.x, dz = from.z - c.z
      let enter = -Infinity, leave = Infinity
      for (const [o, d, lo, hi] of [[dx * sin - dz * cos, dir.x * sin - dir.z * cos, -span - radius, span + radius], [dx * cos + dz * sin, dir.x * cos + dir.z * sin, -radius, radius], [from.y - c.y, dir.y, 0.15, tall]]) {
        if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) return Infinity; continue }
        const a = (lo - o) / d, b = (hi - o) / d
        enter = Math.max(enter, Math.min(a, b))
        leave = Math.min(leave, Math.max(a, b))
      }
      return enter < leave && enter > near ? enter : Infinity
    }
    for (const m of this.motors.list) {
      if (m === skip || distance(m, from) > RANGE) continue
      const t = box(m, m.spec)
      if (t < mark.t) Object.assign(mark, { t, motor: m, person: undefined, traffic: undefined, wall: false })
    }
    for (const c of this.motors.others) {
      if (distance(c, from) > RANGE) continue
      const t = box(c, handling[c.kind])
      if (t < mark.t) Object.assign(mark, { t, traffic: c, motor: undefined, person: undefined, wall: false })
    }
    return mark
  }

  /** Bang, from a muzzle to wherever the line ends. `by` is who shot, if not the player. */
  shot(from: Vector3, dir: Vector3, mark: Mark, by?: Point) {
    at.copy(from).addScaledVector(dir, mark.t)
    this.effects.flash(from.x, from.y, from.z)
    this.effects.tracer(from, at)
    this.sound.play('shot', 1, by)
    if (mark.wall) this.effects.dust(at.x, at.y - 0.1, at.z, 4, '#cfc6b6', 0.5)
    else if (mark.motor || mark.traffic) this.effects.sparks(at.x, at.y, at.z, 6)
    else if (mark.person) this.effects.dust(at.x, at.y - 0.1, at.z, 3, '#e6e1d8', 0.35)
    return at
  }

  /** Whoever a fist finds in front of somebody. */
  swing(from: Point & { heading: number; y: number }) {
    let best: Person | undefined, gap = REACH
    for (const who of this.folk.all()) {
      const far = distance(who, from)
      if (far < gap && who.mood !== 'down' && Math.abs(who.y - from.y) < 1.5 && Math.abs(angle(bearing(from, who), from.heading)) < 1) { gap = far; best = who }
    }
    this.sound.play(best ? 'punch' : 'swing', 1)
    if (best) this.effects.dust(best.x, best.y + 1.4, best.z, 2, '#e6e1d8', 0.3)
    return best
  }

  /** A vehicle goes up. Returns whoever was close, and how close from 0 to 1. */
  blast(motor: Motor) {
    const y = motor.y + 0.6
    this.effects.boom(motor.x, y, motor.z)
    this.motors.blast(motor, BLAST)
    const hit: [Person, number][] = []
    for (const who of this.folk.all()) {
      const share = 1 - distance(who, motor) / BLAST
      if (share <= 0) continue
      this.folk.knock(who, motor, 3 + share * 7, 30 + share * 130, 2 + share * 3)
      hit.push([who, share])
    }
    this.folk.scare(motor, 60, 9, 0.15)
    return hit
  }
  /** How much of a blast somebody at `p` gets. */
  share(motor: Point, p: Point) { return Math.max(0, 1 - distance(motor, p) / BLAST) }
}
