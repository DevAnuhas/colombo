/**
 * Being wanted. Somebody has to see a crime and get through to the police. Then they drive to where it happened and chase
 * whoever they can see. Out of sight, they search around the last place they saw them, and give up after a while.
 */
import type { Collision } from '../ride/Collision'
import type { Folk, Person, Target } from './Folk'
import { pilot, type Motor, type Motors } from './Motors'
import { along, angle, bearing, distance, type Point, type Roads, type Segment } from './Roads'

/** How much trouble something is, and the number of stars it cannot take anybody past. */
const crimes = {
  'crash': { heat: 7, most: 1 },
  'theft': { heat: 10, most: 1 },
  'carjacking': { heat: 18, most: 1 },
  'assault': { heat: 18, most: 1 },
  'hit and run': { heat: 22, most: 2 },
  'gunfire': { heat: 22, most: 2 },
  'killing': { heat: 42, most: 3 },
  'explosion': { heat: 70, most: 4 },
  'assault on an officer': { heat: 45, most: 3 },
  'killing an officer': { heat: 100, most: 5 },
} satisfies Record<string, { heat: number; most: number }>
export type Crime = keyof typeof crimes

const LEVELS = [0, 18, 60, 130, 240, 380] // heat at which each star starts
const HIDE = [0, 14, 22, 32, 44, 58] // seconds out of sight before they give up
const UNITS = [0, 1, 2, 3, 4, 5]
const REPLY = [0, 5, 4.5, 4, 3, 2.5] // seconds until the next car sets off
export const SIGHT = 68, HALF = Math.PI * 0.3 // metres and half the angle an officer sees
const SAME = 9 // seconds in which more of the same is still one crime
const TIP = 10
const CUFFS = 1.25 // seconds an officer needs hold of somebody

export interface Unit { motor: Motor | null; crew: Person[]; /** Officers still sitting in it, the driver included. */ aboard: number; post: Point | null; posted: number; lost: number }
/** What people tell the police. Everybody who saw it holds the same one, and only the first call counts. */
export interface Report { crime: Crime; at: Point; told: boolean; time: number }
/** Something that looks for the player, for the map. */
export interface Eye extends Point { heading: number; sees: boolean; car: boolean }

export class Police {
  stars = 0
  /** Somebody can see the player right now. */
  seen = false
  /** Seconds of hiding left, and out of how many. */
  hide = 0
  /** 0 to 1: how close an arrest is. */
  arrest = 0
  /** Where they last saw the player. */
  last: Point = { x: 0, z: 0 }
  readonly units: Unit[] = []
  eyes: Eye[] = []
  onStars: (stars: number, before: number) => void = () => {}
  onBusted: () => void = () => {}
  /** An officer fires, from a vehicle or on foot. */
  onFire: (from: Person | Motor) => void = () => {}
  /** No trouble however wild it gets, for the film and the tests. */
  off = false
  private heat = 0
  private clock = 0
  private latest: Report | null = null
  /** Seconds that people on the phone can still tell them where the player goes. */
  private tip = 0
  private reply = 0
  private readonly triggers = new WeakMap<object, number>()
  constructor(private roads: Roads, private collision: Collision, private motors: Motors, private folk: Folk) {}

  /** They know where the player is: they can see them, or somebody still can. */
  private get known() { return this.seen || this.tip > 0 }
  get hideFor() { return HIDE[this.stars] }
  /** How far around the last place they saw the player they look. */
  get radius() { return 70 + this.stars * 32 }

  reset() {
    this.set(0)
    this.heat = this.hide = this.arrest = 0
    this.latest = null
    this.seen = false
    for (const { motor, crew } of this.units.splice(0)) {
      if (motor) this.motors.remove(motor)
      for (const who of crew) this.folk.remove(who)
    }
    this.eyes = []
  }
  private set(stars: number) {
    if (stars === this.stars) return
    const before = this.stars
    this.stars = stars
    this.onStars(stars, before)
  }

  /** The police know about it. */
  charge(crime: Crime, at: Point) {
    if (this.off) return
    const { heat, most } = crimes[crime]
    if (this.stars === 0) this.reply = REPLY[1] * 0.7
    this.tip = TIP
    this.heat = Math.max(this.heat, Math.min(this.heat + heat, (LEVELS[most + 1] ?? Infinity) - 1))
    this.last = { x: at.x, z: at.z }
    this.set(Math.max(this.stars, LEVELS.findLastIndex((n) => this.heat >= n)))
    this.hide = this.hideFor
  }
  /** Somebody got through. */
  call(report: Report) {
    if (report.told) return
    report.told = true
    this.charge(report.crime, report.at)
  }
  /** At least so many stars, for a job that goes loud. */
  alarm(stars: number, at: Point) {
    if (this.off) return
    this.heat = Math.max(this.heat, LEVELS[stars])
    this.last = { x: at.x, z: at.z }
    if (!this.stars) this.reply = 3
    this.tip = TIP
    this.set(Math.max(this.stars, stars))
    this.hide = this.hideFor
  }
  /** Something happened. Officers act on what they see; anybody else has to phone. */
  crime(crime: Crime, at: Point, victim?: Person) {
    if (this.off) return
    if (this.eyes.some((eye) => distance(eye, at) < SIGHT && this.collision.clear(eye.x, eye.z, at.x, at.z) === 1)) return this.charge(crime, at)
    if (this.stars && crimes[crime].most <= this.stars) return // they are looking already
    const { latest, clock } = this, report = latest?.crime === crime && clock - latest.time < SAME ? latest : (this.latest = { crime, at: { x: at.x, z: at.z }, told: false, time: clock })
    if (report.told) return
    if (victim && victim.hp > 0 && victim.role !== 'officer') victim.report ??= report
    const loud = crime === 'gunfire' || crime === 'explosion' || crime === 'killing'
    for (const who of this.folk.witnesses(at, loud ? 48 : 24).filter((who) => who !== victim).slice(0, loud ? 3 : 2)) {
      if (crime === 'crash' && Math.random() < 0.7) continue
      who.report = report
      who.then = 'call'
      this.folk.flee(who, at, 5)
    }
  }

  private sees(p: Point, h: number, player: Target, range = SIGHT) {
    const far = distance(p, player)
    return far < range && (far < 11 || Math.abs(angle(bearing(p, player), h)) < HALF) && this.collision.clear(p.x, p.z, player.x, player.z) === 1
  }

  private dispatch(player: Target, seen: (p: Point) => boolean) {
    const { roads, collision, motors, units } = this, spots: { at: Point; line: Segment; score: number }[] = []
    for (const line of roads.segments) {
      if (distance(line.a, player) > 300 || line.half < 2.2) continue
      const at = along(line.a, line.heading, Math.random() * line.length), d = distance(at, player)
      if (d < 90 || d > 240) continue
      spots.push({ at, line, score: Math.abs(d - 125) - Math.cos(angle(bearing(player, at), player.heading)) * (25 + Math.abs(player.speed) * 5) + units.filter(({ motor }) => motor && distance(motor, at) < 60).length * 40 + Math.random() * 30 })
    }
    spots.sort((a, b) => a.score - b.score)
    // Of the best few, the one with the shortest way to go. Close by can still be the far side of the lake.
    let best: { x: number; z: number; heading: number } | null = null, shortest = Infinity, tried = 0
    for (const { at, line } of spots) {
      if (tried === 4) break
      const way = roads.route(at, player, true), next = way.find((p) => distance(p, at) > 12) ?? player
      const heading = Math.cos(angle(line.heading, bearing(at, next))) > 0 ? line.heading : line.heading + Math.PI, start = along(at, heading, 0, -Math.min(1.8, line.half * 0.4))
      if (seen(start) || collision.circle(start.x, start.z, 1.3) || [...motors.list, ...motors.others].some((o) => distance(o, start) < 9)) continue
      tried++
      let long = 0
      for (const [i, p] of way.entries()) long += distance(p, way[i - 1] ?? at)
      if (long < shortest) { shortest = long; best = { ...start, heading } }
    }
    if (!best) return
    const wheels = this.stars === 1 || (this.stars < 4 && this.units.length % 2 === 1), aboard = wheels ? 1 : 2
    const motor = this.motors.add(wheels ? 'police' : 'sedan', wheels ? '#edf3f6' : '#f2f5f8', best, 12)
    motor.siren = true
    motor.driver = { id: 60000 + motor.id * 4, as: 600 + (motor.id % 40), role: 'officer' }
    motor.pilot = pilot('chase', 20)
    this.units.push({ motor, crew: [], aboard, post: null, posted: 0, lost: 0 })
  }

  update(dt: number, player: Target, ride: Motor | null, seen: (p: Point) => boolean) {
    this.clock += dt
    // What everybody sees.
    this.eyes = []
    for (const { motor, crew } of this.units) {
      if (motor?.driver && !motor.wreck) this.eyes.push({ x: motor.x, z: motor.z, heading: motor.heading, sees: this.sees(motor, motor.heading, player), car: true })
      for (const who of crew) if (who.hp > 0) this.eyes.push({ x: who.x, z: who.z, heading: who.heading, sees: this.sees(who, who.heading, player, 50), car: false })
    }
    if (!this.stars) {
      this.heat = Math.max(0, this.heat - dt * 0.25) // small things are forgotten
      this.leave(player, dt, seen)
      return
    }
    this.seen = this.eyes.some((eye) => eye.sees)
    this.tip -= dt
    if (this.known) {
      this.last = { x: player.x, z: player.z }
      this.hide = this.hideFor
      if (this.seen) this.heat += dt * 0.15 * this.stars // a long chase only gets worse
    } else if ((this.hide -= dt * (distance(player, this.last) > this.radius ? 1.8 : 1)) <= 0) {
      this.set(0)
      this.heat = this.arrest = 0
      return
    }
    const live = this.units.filter(({ motor, aboard, crew }) => (motor?.driver && aboard && !motor.wreck) || crew.some((who) => who.hp > 0))
    if (live.length < UNITS[this.stars] && (this.reply -= dt) <= 0) {
      this.dispatch(this.seen ? player : { ...player, ...this.last }, seen)
      this.reply = REPLY[this.stars]
    }

    let held = false
    for (const unit of this.units) {
      const { motor } = unit
      if (motor?.driver && !motor.wreck) this.drive(unit, motor, player, ride, dt, seen)
      for (const who of unit.crew) if (who.hp > 0 && who.mood === 'duty' && this.walk(who, unit, player, ride, dt)) held = true
    }
    this.arrest = held ? this.arrest + dt / CUFFS : Math.max(0, this.arrest - dt * 1.5)
    if (this.arrest >= 1) {
      this.arrest = 0
      this.onBusted()
    }
    this.tidy(player, seen)
  }

  /** Where a unit goes when nobody can see the player. */
  private search(unit: Unit, at: Point, dt: number) {
    if (!unit.post || (unit.posted -= dt) < 0 || distance(at, unit.post) < 14) {
      const first = !unit.post, h = Math.random() * 7, r = first ? 0 : Math.sqrt(Math.random()) * this.radius * 0.85
      unit.post = this.roads.nearest(along(this.last, h, r))
      unit.posted = first ? 40 : 14 // first of all to where it happened
    }
    return unit.post
  }

  private drive(unit: Unit, motor: Motor, player: Target, ride: Motor | null, dt: number, seen: (p: Point) => boolean) {
    const p = (motor.pilot ??= pilot('chase')), far = distance(motor, player), slow = !ride || ride.pace < 2.2
    const { known } = this
    if (known) unit.post = null
    // The first car follows; the others aim ahead, to cut the player off.
    const n = this.units.indexOf(unit), lead = ride ? Math.min(26, ride.pace * 0.9) * (n % 2) : 0
    p.goal = known ? (far < 25 && this.stars < 3 && ride ? along(ride, ride.heading, n % 2 ? 6 : -5, n % 2 ? 0 : (n % 4 ? 2.4 : 0)) : along(player, player.heading, lead)) : this.search(unit, motor, dt)
    p.errand = 'chase'
    p.pace = 24 + this.stars * 2.4
    if (slow && this.stars < 3) p.pace = Math.min(p.pace, 3 + Math.max(0, far - 7) * 0.7) // they want to arrest somebody, not to run them over
    p.ram = this.seen && this.stars >= 3 && !!ride && !slow
    if (this.seen && far < (this.stars >= 3 ? 24 : 11) && slow) {
      p.errand = 'park'
      if (motor.pace < 1.5) this.alight(unit, motor)
    } else if (this.stars >= 3 && far < 34 && this.sees(motor, motor.heading, player, 34)) this.trigger(motor, 1.5, dt)
    unit.lost = far > 90 && motor.pace < 0.8 && !seen(motor) ? unit.lost + dt : 0
  }
  private alight(unit: Unit, motor: Motor) {
    for (let side = 1; unit.aboard > 0; unit.aboard--, side = -1) {
      motor.driver ??= { id: 60000 + motor.id * 4 + unit.aboard, as: 640 + (motor.id % 40) + unit.aboard, role: 'officer' }
      const who = this.folk.spill(motor, side)
      if (who) unit.crew.push(who)
    }
    motor.siren = true
  }
  private board(unit: Unit, who: Person) {
    const { motor } = unit
    if (!motor || motor.wreck || motor.driver?.role === 'wheel') return false
    if (motor.gap(who) > 1.1) return false
    unit.crew.splice(unit.crew.indexOf(who), 1)
    this.folk.remove(who)
    motor.driver ??= { id: who.id, as: who.as, role: 'officer' }
    motor.pilot ??= pilot('chase', 20)
    unit.aboard++
    return true
  }
  private trigger(by: Person | Motor, every: number, dt: number) {
    const left = (this.triggers.get(by) ?? 0.5 + Math.random()) - dt
    this.triggers.set(by, left < 0 ? every * (0.6 + Math.random() * 0.8) : left)
    if (left < 0) this.onFire(by)
    return left
  }

  /** An officer on foot. True while they have got hold of the player. */
  private walk(who: Person, unit: Unit, player: Target, ride: Motor | null, dt: number) {
    const { folk } = this, far = distance(who, player), sees = this.sees(who, bearing(who, player), player, 55)
    const { motor } = unit, usable = motor && !motor.wreck && (!motor.driver || motor.driver.role === 'officer') && motor !== ride
    // They drive on when the player does, or when there is nothing to see here any more.
    if (usable && distance(who, motor) < 45 && ((ride && ride.pace > 5 && far > 12) || (!this.seen && who.time > 4) || far > 60)) {
      who.act = undefined
      if (!this.board(unit, who)) folk.go(who, bearing(who, motor), 5.4, dt)
      return false
    }
    if (this.seen) who.time = 0
    const goal = this.known ? player : this.search(unit, who, dt)
    if (this.stars < 3 || !sees) {
      who.act = this.stars >= 3 ? { gun: true } : undefined
      const reach = ride ? ride.gap(who) : far
      if (sees && reach < 1.15 && (!ride || ride.pace < 1.6)) {
        folk.move(who, bearing(who, player), 0, dt)
        who.act = { aim: { pitch: -0.1, twist: 0, kick: 0 } }
        return true
      }
      folk.go(who, bearing(who, ride && this.seen ? ride.spine(who) : goal), this.seen ? 5.9 : 3.2, dt)
      return false
    }
    // Close in to a dozen metres and shoot.
    const h = bearing(who, player), left = this.trigger(who, 1.05, dt), steps = far > 13 ? 3.4 : far < 5 ? -1.4 : 0
    folk.move(who, h, steps, dt)
    who.act = { gun: true, aim: { pitch: -0.02, twist: 0, kick: left < 0 ? 1 : Math.max(0, (who.act?.aim?.kick ?? 0) - dt * 7) } }
    return false
  }

  /** Off duty: everybody gets back in and drives away. */
  private leave(player: Target, dt: number, seen: (p: Point) => boolean) {
    this.seen = false
    for (const unit of [...this.units]) {
      const { motor, crew } = unit
      if (motor) motor.siren = false
      for (const who of [...crew]) {
        who.act = undefined
        if (who.hp <= 0 || who.mood !== 'duty') continue
        if (motor && !motor.wreck && motor.driver?.role !== 'wheel' && distance(motor, who) < 60) { if (!this.board(unit, who)) this.folk.go(who, bearing(who, motor), 2.2, dt) }
        else if (distance(who, player) > 30 && !seen(who)) { crew.splice(crew.indexOf(who), 1); this.folk.remove(who) }
      }
      if (motor?.driver && !crew.some((who) => who.hp > 0)) {
        if (motor.pilot) Object.assign(motor.pilot, { ...pilot('leave', 11) })
        this.units.splice(this.units.indexOf(unit), 1)
      } else if (!motor?.driver && !crew.length) this.units.splice(this.units.indexOf(unit), 1)
    }
  }
  private tidy(player: Target, seen: (p: Point) => boolean) {
    for (const unit of [...this.units]) {
      const { motor, crew } = unit
      for (const who of [...crew]) if ((who.hp <= 0 && who.time > 20) || (distance(who, player) > 120 && !seen(who))) { crew.splice(crew.indexOf(who), 1); this.folk.remove(who) }
      const gone = !motor || motor.wreck || !this.motors.list.includes(motor) || (!motor.driver && distance(motor, player) > 120)
      if (motor && !motor.wreck && !crew.length && (distance(motor, player) > 330 || unit.lost > 7)) {
        this.motors.remove(motor)
        this.units.splice(this.units.indexOf(unit), 1)
      } else if (gone && !crew.length) {
        if (motor) motor.siren = false
        this.units.splice(this.units.indexOf(unit), 1)
      }
    }
  }
  /** The player took one of their vehicles. */
  lose(motor: Motor) {
    for (const unit of this.units) if (unit.motor === motor) unit.motor = null
    motor.siren = false
  }
}
