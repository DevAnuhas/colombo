/** Four ways to earn money: fares, a race, cars to order and a bag of cash with the police behind it. */
import { districtAt } from '../places'
import type { Marker } from '../render/Markers'
import type { Person } from './Folk'
import type { Kind } from './Handling'
import type { Motor } from './Motors'
import { along, bearing, circuit, distance, type Point } from './Roads'
import type { Sandbox } from './Sandbox'
import type { JobId } from './Save'

export type Icon = JobId | 'goal' | 'person' | 'gate' | 'car' | 'atm' | 'ammo' | 'hospital' | 'station' | 'pin'
export interface Blip extends Point { icon: Icon; label: string; /** Stays on the edge of the minimap when it is out of view. */ rim?: boolean }

export const catalogue: Record<JobId, { title: string; brief: string; pay: string; near: Point }> = {
  fares: { title: 'Tuk-tuk fares', brief: 'Pick people up and take them where they want to go. Quick, smooth rides earn a tip.', pay: 'LKR 200 to 900 each', near: { x: 48, z: 352 } },
  race: { title: 'Galle Road Run', brief: 'Against the clock from Galle Face to Marine Drive. Bring something fast.', pay: 'Up to LKR 4,000', near: { x: 155, z: 622 } },
  order: { title: 'Cars to order', brief: 'A garage in Slave Island wants a certain car. Steal it, lose the police and bring it back in one piece.', pay: 'Up to LKR 5,000', near: { x: 560, z: 420 } },
  bag: { title: 'The Pettah pickup', brief: 'Somebody left a bag of cash in Pettah. The police are watching it.', pay: 'LKR 8,000', near: { x: 700, z: -1120 } },
}
const stops: [name: string, x: number, z: number][] = [
  ['Fort Station', 562, -781], ['the Red Mosque', 759, -1274], ['the Lotus Tower', 1471, 58], ['Beira Lake', 1124, 1102], ['Galle Face Green', 75, 426], ['the World Trade Center', -110, -640],
  ['Union Place', 1380, 840], ['Slave Island', 610, 520], ['Kollupitiya', 470, 1250], ['Pettah Market', 980, -1080], ['Maradana', 1900, 150], ['Hulftsdorp courts', 1650, -1050],
]
const orders: [kind: Kind, color: string, what: string][] = [
  ['sedan', '#7a1622', 'dark red sedan'], ['hatch', '#f0b51d', 'yellow hatchback'], ['van', '#2a63a8', 'blue van'], ['sedan', '#101418', 'black sedan'], ['hatch', '#1f7a53', 'green hatchback'],
]
const MEDALS = [['Gold', 95, 4000], ['Silver', 125, 2500], ['Bronze', 170, 1200]] as const
const TEAL = '#3fe0c0', GOLD = '#ffc23d', PINK = '#ff5fa2'

export class Jobs {
  active: JobId | null = null
  /** Where the route leads. */
  target?: Point
  /** On the way to the target, for the maps. */
  readonly starts: (Point & { id: JobId; heading: number })[]
  /** Who rides along. */
  aboard: number | null = null
  /** Keeps a vehicle on the start line. */
  hold = false
  /** Bottom right: what to keep an eye on. */
  gauges: { label: string; text?: string; share?: number }[] = []
  private step = ''
  private time = 0
  private count = 0
  private gate = 0
  private person?: Person
  private car?: Motor
  private what = ''
  private place = ''
  private fare = 0
  private par = 0
  private mood = 1
  private astray = 0
  private spots: Point[] = []
  constructor(private readonly game: Sandbox) {
    this.starts = (Object.keys(catalogue) as JobId[]).map((id) => ({ id, ...game.roads.kerb(catalogue[id].near, 2) }))
  }

  /** The start marker the player stands in. */
  get here() {
    const { player, police } = this.game
    return this.active || police.stars ? undefined : this.starts.find((s) => distance(s, player) < 4.2)
  }
  get title() { return this.active ? catalogue[this.active].title : '' }

  get markers(): Marker[] {
    const { target, step } = this
    if (!this.active) return this.starts.map((s) => ({ ...s, color: GOLD, r: 2.2 }))
    if (this.active === 'race') return this.spots.slice(this.gate, this.gate + 2).map((at, i) => ({ ...at, color: i ? '#a9d8ff' : GOLD, r: i ? 4 : 7, arrow: !i }))
    if (this.active === 'order' && step === 'find' && this.car) return [{ x: this.car.x, y: this.car.y, z: this.car.z, r: 0, color: PINK, arrow: true }]
    if (step === 'lose' || !target) return []
    if (step === 'seek' && this.person) return [{ ...target, color: TEAL, r: 3 }, { x: this.person.x, y: this.person.y, z: this.person.z, r: 0, color: TEAL, arrow: true }]
    return [{ x: target.x, z: target.z, color: TEAL, r: this.active === 'bag' && step === 'find' ? 0.8 : 4, arrow: this.active === 'bag' }]
  }
  get blips(): Blip[] {
    const { target, step } = this
    if (!this.active) return this.starts.map((s) => ({ x: s.x, z: s.z, icon: s.id, label: catalogue[s.id].title }))
    if (this.active === 'race') return this.spots.slice(this.gate, this.gate + 3).map((at, i) => ({ ...at, icon: 'gate' as const, label: 'Checkpoint', rim: !i }))
    if (this.car && this.car !== this.game.ride) return [{ x: this.car.x, z: this.car.z, icon: 'car', label: this.what, rim: true }]
    if (!target || step === 'lose') return []
    return [{ x: target.x, z: target.z, icon: step === 'seek' ? 'person' : 'goal', label: step === 'seek' ? 'Passenger' : 'Destination', rim: true }]
  }

  begin(id: JobId) {
    const { game } = this
    this.clear()
    this.active = id
    this.count = 0
    game.feed.say(catalogue[id].title, 4)
    if (id === 'fares') {
      if (game.kind !== 'tuktuk') this.step = 'tuk'
      else this.seek()
    } else if (id === 'race') {
      if (!game.ride) {
        game.feed.say('Come back in a vehicle')
        this.clear()
        return
      }
      const grid = this.starts.find((s) => s.id === 'race')!
      game.ride.teleport(grid.x, grid.z, grid.heading) // facing the right way
      game.onMove()
      this.spots = circuit.slice(2)
      this.gate = 0
      this.step = 'count'
      this.time = 3.6
      this.hold = true
      this.target = this.spots[0]
    } else if (id === 'order') {
      const [kind, color, what] = orders[(game.save.progress.done.order ?? 0) % orders.length], home = this.starts.find((s) => s.id === 'order')!
      const at = this.parking(home, 420, 800, kind === 'van' ? 1 : 1.2)
      this.car = game.motors.add(kind, color, at)
      this.car.owned = true
      this.what = what
      this.place = districtAt(at.x, at.z)
      this.step = 'find'
      this.target = at
    } else {
      this.step = 'find'
      const kerb = game.roads.kerb({ x: 1010, z: -1105 }), spot = game.folk.waitingSpot(kerb, kerb.heading)
      this.target = { x: spot.x, z: spot.z }
    }
  }
  /** Somewhere at the side of a road, so far from a point. */
  private parking(from: Point, near: number, far: number, inset: number) {
    const { roads, collision } = this.game
    for (let i = 0; i < 400; i++) {
      const line = roads.segments[Math.floor(Math.random() * roads.segments.length)], d = distance(line.a, from)
      if (line.length < 24 || line.half < 2.8 || d < near || d > far || line.a.z > 1250) continue
      const at = along(line.a, line.heading, line.length / 2, -(line.half - inset))
      if (!collision.circle(at.x, at.z, 1.1)) return { ...at, heading: line.heading }
    }
    return roads.kerb(along(from, 0, near))
  }

  /** Stop without a word. */
  clear() {
    this.active = null
    this.target = undefined
    this.hold = false
    this.step = this.game.feed.objective = ''
    this.gauges = []
    this.aboard = null
    this.astray = this.time = 0
    if (this.person) this.game.folk.remove(this.person)
    if (this.car && this.car !== this.game.ride) this.car.owned = false
    this.person = this.car = undefined
    this.game.foot.bag = false
  }
  fail(why: string) {
    if (!this.active) return
    const fares = this.active === 'fares'
    this.clear()
    if (fares) return this.game.feed.say(why)
    this.game.feed.show({ title: 'Mission failed', tone: 'fail', lines: [why] })
    this.game.sound.play('fail')
  }
  private pass(pay: number, lines: string[]) {
    const id = this.active!, { done } = this.game.save.progress
    done[id] = (done[id] ?? 0) + 1
    const { title } = this
    this.clear()
    this.game.earn(pay, true)
    this.game.feed.show({ title: 'Mission passed', tone: 'pass', lines: [title, ...lines], pay })
    this.game.sound.play('pass')
    this.game.save.write()
  }
  /** The player crashed, `blow` m/s hard. */
  bumped(blow: number) {
    if (this.aboard === null || blow < 1.6) return
    this.mood = Math.max(0, this.mood - 0.04 * blow)
    if (blow > 3) this.game.feed.say(['“Ayyo! Slowly, slowly!”', '“Are you trying to kill us?”', '“I should have taken the bus.”'][Math.floor(Math.random() * 3)], 2.6)
  }

  /** One second must not pass without `ok`, or the job is off. */
  private stay(ok: boolean, dt: number, text: string, seconds: number, why: string) {
    if (ok) {
      this.astray = 0
      return true
    }
    this.astray += dt
    this.game.feed.objective = `${text} (${Math.ceil(seconds - this.astray)})`
    if (this.astray >= seconds) this.fail(why)
    return false
  }

  update(dt: number) {
    const { active } = this
    this.gauges = []
    if (active === 'fares') this.drive(dt)
    else if (active === 'race') this.race(dt)
    else if (active === 'order') this.order(dt)
    else if (active === 'bag') this.pickup(dt)
  }

  // --- Fares -------------------------------------------------------------------------------------------------------

  private seek() {
    const { game } = this, { player, roads, folk } = game
    this.step = 'seek'
    this.target = undefined
    for (let i = 0; i < 160; i++) {
      const line = roads.segments[Math.floor(Math.random() * roads.segments.length)], far = distance(line.a, player)
      if (far < 60 || far > 240 + i || line.a.z > 1250 || line.half < 2.4) continue
      const stop = roads.kerb(along(line.a, line.heading, line.length / 2)), at = folk.waitingSpot(stop, stop.heading)
      if (at === stop) continue
      this.person = folk.add({ ...at, heading: bearing(at, stop) }, 'street', 'stand')
      this.target = { x: stop.x, z: stop.z }
      return
    }
  }
  private drive(dt: number) {
    const { game } = this, { feed, police, folk } = game, { ride } = game, tuk = ride?.kind === 'tuktuk' ? ride : null
    if (this.step === 'tuk') {
      feed.objective = 'Get into a tuk-tuk'
      if (tuk) this.seek()
      return
    }
    if (!this.stay(!!tuk, dt, 'Get back in a tuk-tuk', 25, 'You gave up on your fares') || !tuk) return
    this.gauges = [{ label: 'Fares', text: String(this.count) }]
    if (this.step === 'pause') {
      feed.objective = ''
      if ((this.time -= dt) < 0) this.seek()
      return
    }
    const { person, target } = this
    if (!target) return this.seek()
    const far = distance(tuk, target)
    if (this.step === 'seek' && person) {
      feed.objective = far < 14 ? 'Stop next to your passenger' : 'Pick up your passenger'
      if (person.mood !== 'stand' && person.mood !== 'go') { // scared off or run over
        this.person = undefined
        feed.say('You lost your passenger')
        this.step = 'pause'
        this.time = 1.5
        return
      }
      const gap = tuk.gap(person)
      if (tuk.pace < 0.9 && gap < 8) {
        if (person.mood === 'stand') folk.set(person, 'go')
        person.goal = { x: tuk.x, z: tuk.z }
      } else if (person.mood === 'go' && tuk.pace > 2.5) folk.set(person, 'stand')
      if (person.mood !== 'go' || gap > 0.75) return
      folk.remove(person)
      this.person = undefined
      this.aboard = person.as
      game.sound.play('step', 1.4) // a tuk-tuk has no doors
      const choices = stops.map(([name, x, z]) => ({ name, ...game.roads.kerb({ x, z }) })).filter((s) => distance(s, tuk) > 320 && distance(s, tuk) < 1500)
      const goal = choices[Math.floor(Math.random() * choices.length)], path = game.roads.route(tuk, goal)
      let long = 0
      for (let i = 1; i < path.length; i++) long += distance(path[i - 1], path[i])
      this.target = { x: goal.x, z: goal.z }
      this.place = goal.name
      this.fare = Math.round((90 + long * 0.34) / 10) * 10
      this.par = this.time = long / 8.5 + 12
      this.mood = 1
      this.step = 'ride'
      feed.say(`“${['Take me to', 'Can you go to', 'I am late for'][this.count % 3]} ${goal.name}${this.count % 3 ? '?' : ', please.'}”`, 3.5)
      return
    }
    this.time -= dt
    this.gauges.push({ label: 'Tip', share: this.tip })
    feed.objective = far < 16 ? 'Stop to let them out' : `Drive to ${this.place}`
    if (police.stars && tuk.pace < 3) {
      this.letOut(tuk, true)
      feed.say('Your passenger wants nothing to do with the police', 4)
      this.step = 'pause'
      this.time = 6
      return
    }
    if (far > 11 || tuk.pace > 0.9) return
    const tip = Math.round((this.fare * 0.6 * this.tip) / 10) * 10
    this.letOut(tuk, false)
    game.earn(this.fare + tip)
    this.count++
    const { done } = game.save.progress
    done.fares = (done.fares ?? 0) + 1
    feed.say(`Fare LKR ${this.fare}${tip ? `, tip ${tip}` : ''}`, 4)
    this.step = 'pause'
    this.time = 3
  }
  private get tip() { return Math.max(0, Math.min(1, this.time / this.par * 1.6)) * this.mood }
  private letOut(tuk: Motor, runs: boolean) {
    const { folk, collision } = this.game, side = [-1, 1].find((s) => { const p = along(tuk, tuk.heading, 0, s * 1.4); return !collision.circle(p.x, p.z, 0.3) }) ?? -1
    const who = folk.add({ ...along(tuk, tuk.heading, 0, side * 1.3), y: tuk.y, heading: tuk.heading + (side * Math.PI) / 2 }, 'street', 'go', this.aboard ?? undefined)
    who.goal = folk.waitingSpot(tuk, tuk.heading)
    who.lasts = 12
    if (runs) { who.mood = 'flee'; who.from = tuk }
    this.aboard = null
    this.target = undefined
    this.game.sound.play('step', 1.4) // a tuk-tuk has no doors
  }

  // --- The race ----------------------------------------------------------------------------------------------------

  private race(dt: number) {
    const { game } = this, { feed, ride, player } = game
    if (this.step === 'count') {
      const before = Math.ceil(this.time)
      this.time -= dt
      feed.objective = ''
      if (this.time > 0) {
        feed.line = String(Math.min(3, Math.ceil(this.time)))
        if (Math.ceil(this.time) !== before) game.sound.play('tick')
        return
      }
      this.hold = false
      this.step = 'go'
      this.time = 0
      feed.say('Go!', 1.2)
      game.sound.play('go')
    }
    this.time += dt
    const next = MEDALS.find(([, limit]) => this.time < limit)
    this.gauges = [{ label: 'Time', text: clock(this.time) }, { label: 'Checkpoint', text: `${this.gate + 1}/${this.spots.length}` }, ...(next ? [{ label: next[0], text: clock(next[1]) }] : [])]
    if (!next) return this.fail('Too slow')
    if (!this.stay(!!ride, dt, 'Get back in a vehicle', 12, 'You left the race')) return
    feed.objective = this.gate === 0 ? 'Drive through the checkpoints' : ''
    if (distance(player, this.spots[this.gate]) > 11) return
    game.sound.play('tick')
    if (++this.gate < this.spots.length) {
      this.target = this.spots[this.gate]
      return
    }
    const { progress } = game.save, record = !progress.best || this.time < progress.best
    if (record) progress.best = this.time
    this.pass(next[2], [`${next[0]}, ${clock(this.time)}`, record ? 'New best time' : `Best ${clock(progress.best)}`])
  }

  // --- Cars to order -----------------------------------------------------------------------------------------------

  private order(dt: number) {
    const { game } = this, { feed, police, ride } = game, car = this.car!, home = this.starts.find((s) => s.id === 'order')!
    if (car.wreck || car.fuse < Infinity) return this.fail('You wrecked the car')
    if (this.step === 'find') {
      this.target = { x: car.x, z: car.z }
      feed.objective = `Steal the ${this.what} in ${this.place}`
      if (ride !== car) return
      this.step = 'lose'
      this.time = 2.2
      feed.say('The alarm goes off')
    }
    if (this.time > 0 && (this.time -= dt) <= 0) police.alarm(2, car)
    this.gauges = [{ label: 'Condition', share: car.hp / car.full }]
    if (ride !== car) {
      this.target = { x: car.x, z: car.z }
      feed.objective = `Get back in the ${this.what}`
      if (distance(game.player, car) > 260) this.fail('You left the car behind')
      return
    }
    if (police.stars || this.time > 0) {
      this.step = 'lose'
      this.target = undefined
      feed.objective = 'Lose the police'
      return
    }
    this.step = 'home'
    this.target = home
    feed.objective = 'Take the car to the garage in Slave Island'
    if (distance(car, home) > 5 || car.pace > 1) return
    const shape = Math.max(0, car.hp / car.full), pay = Math.round((1500 + 3500 * shape) / 50) * 50
    game.getOut()
    this.car = undefined
    car.owned = false
    car.grudge = 0
    this.pass(pay, [`${Math.round(shape * 100)}% in one piece`])
  }

  // --- The bag -----------------------------------------------------------------------------------------------------

  private pickup(dt: number) {
    const { game } = this, { feed, police, foot, ride, player } = game
    this.time += dt
    if (this.step === 'find') {
      feed.objective = distance(player, this.target!) < 25 && ride ? 'Get out and take the bag' : 'Go and get the bag'
      if (ride || distance(foot, this.target!) > 1.3) return
      foot.bag = true
      game.sound.play('cash')
      police.alarm(3, foot)
      this.step = 'lose'
      feed.say('It was a trap. Get out of here!')
      return
    }
    if (police.stars) {
      this.step = 'lose'
      this.target = undefined
      feed.objective = 'Lose the police'
      return
    }
    this.step = 'drop'
    this.target ??= game.roads.kerb({ x: 800, z: 880 }, 2)
    feed.objective = 'Take the bag to the boat house by Beira Lake'
    if (distance(player, this.target) > 4.5 || (ride && ride.pace > 1)) return
    this.pass(8000, ['Not a rupee missing'])
  }
}
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
