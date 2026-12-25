/** Everybody on foot except the player: people on the pavement, drivers who got out, passengers and police officers. */
import type { Act } from '../render/acting'
import type { People } from '../render/People'
import type { Role } from '../render/wardrobe'
import type { Collision } from '../ride/Collision'
import { random } from '../world/plants'
import type { Fields } from '../world/surfaces'
import type { Motor } from './Motors'
import type { Report } from './Police'
import { along, angle, bearing, distance, type Point, type Roads, type Segment } from './Roads'

export type Mood = 'stroll' | 'flee' | 'dive' | 'down' | 'rise' | 'cower' | 'yield' | 'call' | 'fight' | 'stand' | 'go' | 'duty'
export interface Person extends Point {
  id: number
  /** Picks who this is. */
  as: number
  role: Role | 'officer'
  y: number
  heading: number
  speed: number
  hp: number
  mood: Mood
  /** Seconds in this mood, and how many of them it lasts. */
  time: number
  lasts: number
  /** What comes after running away. */
  then?: 'call' | 'fight'
  /** What to tell the police. */
  report?: Report
  /** What it runs from, or where it goes. */
  from?: Point
  goal?: Point
  /** Which way it goes for a moment to get round something. */
  detour?: number
  /** Thrown through the air. */
  vx: number
  vz: number
  vy: number
  air: number
  back: boolean
  punch: number
  nerve: number
  act?: Act
  /** Has money on them. */
  purse: number
  /** Part of the crowd that walks the pavements of the streets nearby. */
  walk?: { line: Segment; side: number; sign: number; wait: number; pace: number }
}
/** The player, as far as everybody else is concerned. */
export interface Target extends Point { y: number; speed: number; heading: number; onFoot: boolean; down: boolean }

const CROWD = 72
export const REACH = 1.25 // metres a punch goes

export class Folk {
  readonly walkers: Person[] = []
  readonly others: Person[] = []
  // Who somebody is depends on their number, which others take over at the edge of the active area.
  private readonly slots = Array.from({ length: CROWD }, (_, i) => CROWD - i)
  private rand = random(12345)
  private nearby: Segment[] = []
  private anchor = { x: Infinity, z: Infinity }
  private count = 0
  /** Somebody got through to the police. */
  onCall: (report: Report) => void = () => {}
  /** Somebody punched the player. */
  onPunch: (by: Person) => void = () => {}
  /** A vehicle hit somebody at so many metres per second. */
  onStruck: (who: Person, by: Motor, speed: number) => void = () => {}
  /** Somebody is heard: frightened, startled or hit. */
  onCry: (who: Person, how: 'scream' | 'gasp' | 'groan') => void = () => {}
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
    this.others.length = 0
    if (seed !== undefined) {
      this.rand = random(seed)
      this.slots.sort((a, b) => b - a)
    }
    this.anchor.x = Infinity
  }
  /** Everybody there is. */
  *all() {
    yield* this.walkers
    yield* this.others
  }

  /** A visible spot beside the road, even on a divided one. */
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

  private person(p: Point & { y?: number }, id: number, as: number, role: Person['role']): Person {
    return { x: p.x, z: p.z, y: p.y ?? 0, id, as, role, heading: 0, speed: 0, hp: 100, mood: 'stroll', time: 0, lasts: 0, vx: 0, vz: 0, vy: 0, air: 0, back: true, punch: 0, nerve: 0, purse: 100 + ((as * 137) % 900) }
  }
  /** Put somebody somewhere who does not belong to the crowd. */
  add(p: Point & { y?: number; heading: number }, role: Person['role'], mood: Mood, as = 90000 + this.count) {
    const who = this.person(p, 70000 + ++this.count, as, role)
    who.heading = p.heading
    who.mood = mood
    who.lasts = Infinity
    if (role === 'officer') who.hp = 130
    this.others.push(who)
    return who
  }
  remove(who: Person) {
    const i = this.others.indexOf(who)
    if (i >= 0) this.others.splice(i, 1)
  }

  private spawn(player: Point) {
    for (let i = 0; i < 32 && this.nearby.length; i++) {
      const line = this.nearby[Math.floor(this.rand() ** 1.55 * this.nearby.length)]
      const sign = this.rand() > 0.5 ? 1 : -1,
        side = (this.rand() > 0.5 ? 1 : -1) * (line.half + 0.72 + this.rand() * 1.55)
      const p = along(line.a, line.heading, this.rand() * line.length, side)
      const d = distance(player, p)
      if (d < 6 || d > 215 || !this.valid(p) || this.walkers.some((w) => distance(p, w) < 2.4)) continue
      const id = this.slots.pop()!, who = this.person(p, id, id, 'street')
      who.walk = { line, side, sign, wait: 0, pace: 1.05 + this.rand() * 0.65 }
      who.heading = line.heading + (sign < 0 ? Math.PI : 0)
      this.walkers.push(who)
      return
    }
  }
  private next(walk: NonNullable<Person['walk']>) {
    const end = walk.sign > 0 ? walk.line.b : walk.line.a
    const choices = this.nearby.filter((l) => l !== walk.line && (l.a === end || l.b === end))
    const line = choices[Math.floor(this.rand() * choices.length)]
    if (line) {
      const sign = line.a === end ? 1 : -1
      walk.side = Math.sign(walk.side * walk.sign * sign) * (line.half + 1.25)
      walk.sign = sign
      walk.line = line
    } else walk.sign *= -1
    walk.wait = 0.65 + this.rand() * 2.4
  }

  // --- What happens to people --------------------------------------------------------------------------------------

  set(who: Person, mood: Mood, lasts = Infinity) {
    who.mood = mood
    who.time = 0
    who.lasts = lasts
    who.act = undefined
  }
  /** Still able to do something about it. */
  up(who: Person) { return who.mood !== 'down' && who.mood !== 'rise' && who.mood !== 'dive' && who.hp > 0 }

  flee(who: Person, from: Point, seconds: number) {
    if (!this.up(who) || who.mood === 'duty') return
    who.from = { x: from.x, z: from.z }
    if (who.mood !== 'flee') this.set(who, 'flee', seconds)
    else who.lasts = Math.max(who.lasts, who.time + seconds)
  }
  /** A bang or a horn: everybody around gets away from it, and some just duck. Nobody screams at a horn. */
  scare(at: Point, reach: number, seconds: number, ducks = 0, screams = 0.6) {
    for (const who of this.all()) {
      const far = distance(who, at)
      if (far > reach || !this.up(who) || who.mood === 'duty' || who.mood === 'go' || who.mood === 'yield') continue
      if ((who.mood === 'stroll' || who.mood === 'stand') && Math.random() < screams) this.onCry(who, 'scream')
      if (who.mood === 'stroll' && Math.random() < ducks) this.set(who, 'cower', 3 + Math.random() * 4)
      else if (who.mood !== 'cower' && who.mood !== 'fight') this.flee(who, at, seconds * (0.7 + Math.random() * 0.6))
      who.from = { x: at.x, z: at.z }
    }
  }
  /** Knock somebody down, `force` metres per second away from `from`. */
  knock(who: Person, from: Point, force: number, damage: number, lift = 0) {
    const h = bearing(from, who)
    if (who.hp > 0) this.onCry(who, 'groan')
    who.hp -= damage
    who.vx = Math.sin(h) * force
    who.vz = -Math.cos(h) * force
    who.vy = lift
    who.air = Math.max(who.air, 0.05)
    who.back = Math.cos(angle(h, who.heading)) < 0
    who.from = { x: from.x, z: from.z }
    who.act = undefined
    this.set(who, 'down', who.hp > 0 ? 1.8 + Math.random() * 1.6 : Infinity)
  }
  /** Who can see something happen, nearest first. */
  witnesses(at: Point, reach: number) {
    const seen: Person[] = []
    for (const who of this.all()) if (who.role !== 'officer' && this.up(who) && (who.mood === 'stroll' || who.mood === 'flee' || who.mood === 'stand') && !who.report && distance(who, at) < reach && this.collision.clear(who.x, who.z, at.x, at.z) === 1) seen.push(who)
    return seen.sort((a, b) => distance(a, at) - distance(b, at))
  }
  /** Get out of a vehicle, or be thrown out of it. */
  spill(m: Motor, side = -1): Person | null {
    const { driver } = m
    if (!driver) return null
    const at = [side, -side].map((s) => along(m, m.heading, -0.3, s * (m.spec.radius + 0.55))).find((p) => !this.collision.circle(p.x, p.z, 0.3, m.y)) ?? along(m, m.heading, -m.spec.span - m.spec.radius - 0.5)
    const who = this.person({ ...at, y: m.y }, driver.id, driver.as, driver.role)
    who.heading = bearing(m, at)
    who.mood = driver.role === 'officer' ? 'duty' : 'stand'
    who.lasts = 1.2
    if (driver.role === 'officer') who.hp = 130
    this.others.push(who)
    m.driver = null
    m.pilot = null
    m.siren &&= driver.role === 'officer'
    return who
  }

  /** Walk one step, round whatever is in the way. */
  move(who: Person, heading: number, speed: number, dt: number) {
    who.heading += angle(heading, who.heading) * Math.min(1, dt * 9)
    who.speed = speed
    if (!speed) return true
    const p = along(who, who.heading, speed * dt), hit = this.collision.bump(p.x, p.z, 0.3, who.y)
    if (hit) {
      // Slide along it, the way that leads there sooner.
      const aside = Math.sin(who.heading) * hit.nz + Math.cos(who.heading) * hit.nx > 0 ? 1 : -1
      p.x += hit.nx * hit.depth - hit.nz * aside * speed * dt * 0.7
      p.z += hit.nz * hit.depth + hit.nx * aside * speed * dt * 0.7
      if ((this.collision.bump(p.x, p.z, 0.28, who.y)?.depth ?? 0) > 0.05) return false
    }
    who.x = p.x
    who.z = p.z
    return true
  }

  /** The same, but find a way round what it cannot slide along. */
  go(who: Person, heading: number, speed: number, dt: number) {
    if (!this.move(who, who.detour ?? heading, speed, dt)) who.detour = who.heading + 1.8 * (who.id % 2 ? 1 : -1)
    else if (Math.random() < dt * 1.5) who.detour = undefined
  }

  // --- Every frame -------------------------------------------------------------------------------------------------

  /** `cars` are those that could run somebody over. */
  update(dt: number, player: Target, cars: Motor[], horn: boolean, people: People, seen: (p: Point) => boolean) {
    if (distance(player, this.anchor) > 36) {
      this.anchor = { x: player.x, z: player.z }
      this.nearby = this.roads.segments
        .filter((l) => distance(l.a, player) < 280 + l.length && l.length > 11)
        .sort((a, b) => distance(a.a, player) - distance(b.a, player))
    }
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const who = this.walkers[i], far = distance(player, who)
      if (far > 250 || (who.hp <= 0 && who.time > 22 && far > 25 && !seen(who))) this.slots.push(this.walkers.splice(i, 1)[0].id)
    }
    for (let i = this.others.length - 1; i >= 0; i--) {
      const who = this.others[i], far = distance(player, who)
      if (who.mood !== 'go' && who.mood !== 'stand' && who.mood !== 'duty' && (far > 200 || (far > 45 && !seen(who) && who.time > (who.hp > 0 ? 6 : 22)))) this.others.splice(i, 1)
    }
    for (let tries = 0; this.slots.length && tries < 90; tries++) this.spawn(player)
    if (horn) this.scare(player, 13, 1.4, 0, 0)

    const fast = cars.filter((c) => c.pace > 1.1)
    for (const who of this.all()) {
      const far = distance(who, player)
      who.time += dt
      who.nerve -= dt
      who.punch = who.punch > 0 ? Math.max(0, who.punch - dt * 2.6) : 0
      if (far < 90) for (const car of fast) if (this.meets(who, car)) break
      this.behave(who, player, dt)
      if (who.mood !== 'stroll' || who.walk === undefined) who.y = this.ground.rise(who.x, who.z, who.y)
      if (far < 180) people.walk(who.id, who.role, { x: who.x, z: who.z, y: (who.walk ? this.ground.rise(who.x, who.z) : who.y) + this.ground.height(who.x, who.z, who.y), heading: who.heading, speed: who.speed, air: who.air, act: this.acting(who) }, dt, who.as)
    }
  }

  /** Get out of the way of a vehicle, or fail to. */
  private meets(who: Person, car: Motor) {
    if (Math.abs(car.y - who.y) > 2 || distance(who, car) > 30) return false
    const { vx, vz } = car, pace = car.pace, gap = car.gap(who)
    if (gap < 0.26 && who.mood !== 'dive') {
      const spine = car.spine(who), h = bearing(spine, who), into = Math.sin(h) * vx - Math.cos(h) * vz
      if (who.mood === 'down') {
        if (into > 1) this.push(who, h, into * 0.8)
        return true
      }
      who.x += Math.sin(h) * (0.26 - gap)
      who.z -= Math.cos(h) * (0.26 - gap)
      if (into < 2.2) {
        this.flee(who, car, 2)
        return true
      }
      this.knock(who, spine, into * 0.75, Math.max(0, into - 2.4) * 7, Math.min(4.2, into * 0.27))
      who.vx += vx * 0.35
      who.vz += vz * 0.35
      car.speed *= 1 - Math.min(0.25, 60 / car.spec.mass)
      this.onStruck(who, car, into)
      return true
    }
    if (pace < 4.5 || !this.up(who) || who.nerve > 0 || who.mood === 'duty') return false
    // Will it come past here within a second?
    const dx = who.x - car.x, dz = who.z - car.z, ahead = (dx * vx + dz * vz) / pace, aside = (dx * vz - dz * vx) / pace, clearance = Math.abs(aside) - car.spec.radius
    if (ahead < 0 || ahead - car.spec.span - car.spec.radius > pace * 0.95 || clearance > 1.1) return false
    who.nerve = 1.6
    if (Math.random() < 0.22) return false // too slow
    const h = Math.atan2(vx, -vz) + (aside > 0 ? -1 : 1) * Math.PI * 0.5 // away from its path
    who.heading = h
    who.vx = Math.sin(h) * 5
    who.vz = -Math.cos(h) * 5
    who.vy = 2
    who.air = 0.05
    who.back = false
    who.from = { x: car.x, z: car.z }
    this.set(who, 'dive', 0.95)
    this.onCry(who, 'gasp')
    return true
  }
  private push(who: Person, h: number, force: number) {
    who.vx = Math.sin(h) * force
    who.vz = -Math.cos(h) * force
  }

  private behave(who: Person, player: Target, dt: number) {
    const over = who.time >= who.lasts
    if (who.air > 0 || who.vx || who.vz) this.fly(who, dt)
    switch (who.mood) {
      case 'dive':
        if (over) this.set(who, 'rise', 0.95)
        return
      case 'down':
        who.speed = 0
        if (over) this.set(who, 'rise', 1)
        return
      case 'rise':
        who.speed = 0
        if (!over) return
        if (who.role === 'officer') return this.set(who, 'duty')
        if (who.then === 'fight' && player.onFoot) return this.set(who, 'fight', 14)
        who.then ??= who.report || Math.random() < 0.4 ? 'call' : undefined
        return this.set(who, 'flee', 5 + Math.random() * 4)
      case 'cower':
        who.speed = 0
        if (over) this.set(who, 'flee', 6)
        return
      case 'yield':
        who.speed = 0
        this.move(who, bearing(who, player), 0, dt)
        if (over) this.flee(who, player, 8)
        return
      case 'call':
        who.speed = 0
        if (!over) return
        if (who.report) this.onCall(who.report)
        who.report = who.then = undefined
        return this.set(who, 'flee', 4)
      case 'flee': {
        const from = who.from ?? player, away = distance(from, who)
        if (over) {
          if (who.then === 'call' && who.report && away > 9) return this.set(who, 'call', 3.6)
          who.then = undefined
          return this.settle(who)
        }
        if (who.then === 'call' && who.report && who.time > 2.2 && away > 16) return this.set(who, 'call', 3.6)
        const h = away < 14 || !who.walk ? bearing(from, who) + Math.sin(who.id * 7) * 0.5 : this.course(who.walk, who, Math.cos(bearing(from, who) - who.walk.line.heading) > 0 ? 1 : -1)
        this.go(who, h, 4.4 + (who.id % 5) * 0.16, dt)
        return
      }
      case 'fight': {
        const far = distance(who, player)
        if (over || !player.onFoot || player.down || far > 18) return this.flee(who, player, 5)
        this.move(who, bearing(who, player), far > REACH * 0.85 ? 3.3 : 0, dt)
        if (far < REACH && who.punch <= 0 && who.nerve <= 0) {
          who.punch = 1
          who.nerve = 0.9 + Math.random() * 0.5
          this.onPunch(who)
        }
        return
      }
      case 'stand':
        who.speed = 0
        if (over) {
          who.then ??= Math.random() < 0.5 ? 'call' : undefined
          this.set(who, 'flee', 6)
        }
        return
      case 'go':
        if (who.goal) this.go(who, bearing(who, who.goal), distance(who, who.goal) > 0.6 ? 2.6 : 0, dt)
        return
      case 'duty':
        return
      default:
        if (who.walk) this.stroll(who, who.walk, dt)
    }
  }
  /** Back to where people walk. */
  private settle(who: Person) {
    if (!who.walk) return this.set(who, 'flee', 20)
    this.set(who, 'stroll')
    who.walk.wait = 0
  }
  private fly(who: Person, dt: number) {
    const x = who.x + who.vx * dt, z = who.z + who.vz * dt, hit = this.collision.circle(x, z, 0.3, who.y)
    if (hit) {
      const into = who.vx * hit.nx + who.vz * hit.nz
      if (into < 0) { who.vx -= hit.nx * into * 1.2; who.vz -= hit.nz * into * 1.2 }
    } else {
      who.x = x
      who.z = z
    }
    who.vy -= 9.8 * dt
    who.air = Math.max(0, who.air + who.vy * dt)
    const drag = Math.exp(-(who.air > 0 ? 0.3 : 5) * dt)
    who.vx *= drag
    who.vz *= drag
    if (!who.air) {
      who.vy = 0
      if (Math.hypot(who.vx, who.vz) < 0.2) who.vx = who.vz = 0
    }
  }
  /** The way along the pavement. */
  private course({ line, side }: NonNullable<Person['walk']>, p: Point, sign: number) {
    const at = (p.x - line.a.x) * Math.sin(line.heading) - (p.z - line.a.z) * Math.cos(line.heading)
    return bearing(p, along(line.a, line.heading, at + sign * 2, side))
  }
  private stroll(who: Person, walk: NonNullable<Person['walk']>, dt: number) {
    walk.wait -= dt
    const { line, sign } = walk
    const at = (who.x - line.a.x) * Math.sin(line.heading) - (who.z - line.a.z) * Math.cos(line.heading)
    if (walk.wait <= 0 && (sign > 0 ? at >= line.length - 1 : at <= 1)) this.next(walk)
    const h = bearing(who, along(line.a, line.heading, at + sign * 2, walk.side))
    who.heading += angle(h, who.heading) * Math.min(1, dt * 9)
    who.speed = walk.wait > 0 ? 0 : walk.pace
    const p = along(who, who.heading, who.speed * dt)
    if (who.speed && (this.valid(p) || !this.valid(who))) Object.assign(who, p)
    else if (who.speed) {
      who.speed = 0
      walk.sign *= -1
      who.heading += Math.PI
      walk.wait = 1 + this.rand()
    }
  }

  private acting(who: Person): Act | undefined {
    const { time, back, punch } = who
    switch (who.mood) {
      case 'dive': return { fall: Math.min(1, time / 0.4) }
      case 'down': return { fall: Math.min(1, time / 0.32), back }
      case 'rise': return { fall: Math.max(0, 1 - time / who.lasts), back }
      case 'cower': return { duck: Math.min(1, time * 4), hands: 'head' }
      case 'yield': return { hands: 'up' }
      case 'call': return { phone: true }
      case 'fight': return { guard: true, punch: punch * (who.time % 2 > 1 ? 1 : -1) }
      case 'stand': return who.lasts === Infinity ? { hands: 'wave' } : undefined
      default: return who.act
    }
  }
}
