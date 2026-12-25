import { Frustum, Matrix4, Vector3, type PerspectiveCamera, type Scene } from 'three'
import { districtAt } from '../places'
import type { Act } from '../render/acting'
import { Effects } from '../render/Effects'
import { Markers, type Marker } from '../render/Markers'
import type { Crowd, Garage } from '../render/models'
import { People } from '../render/People'
import { StreetLights } from '../render/StreetLights'
import { Vehicles } from '../render/Vehicles'
import { looks, persona, type Role } from '../render/wardrobe'
import { Collision } from '../ride/Collision'
import type { SceneData } from '../street/scene'
import type { Traffic } from '../street/Traffic'
import type { Manifest } from '../tiles/format'
import type { Fields } from '../world/surfaces'
import { Sound } from './Audio'
import { Combat } from './Combat'
import { Feed } from './Feed'
import { Folk, type Person, type Target } from './Folk'
import { bike, handling, hasDoors, paint, type Kind } from './Handling'
import { Jobs } from './Jobs'
import { Motors, pilot, type Crash, type Motor } from './Motors'
import { CLIP, Player, type Input, type Weapon } from './Player'
import { Police } from './Police'
import { along, angle, bearing, distance, Roads, type Point } from './Roads'
import { Save } from './Save'
import { hospital, PRICE, ROUNDS, Spots, station } from './Spots'

const FARE = 76 // whoever rides along for money
const LOOT = 45 // seconds that dropped money lies around
const LINGER = 4.4 // seconds between the end and waking up somewhere
const COLOURS = ['#a93226', '#1f6f78', '#2a4d7c', '#d1892b', '#3f3f46', '#e6e0d3', '#4b7a47', '#c9ccd1']
const from = new Vector3(), dir = new Vector3(), spot = new Vector3(), frustum = new Frustum(), view = new Matrix4()

type Plan = { due: number; what: 'leave' | 'flee' | 'fight' | 'call' }

export class Sandbox {
  readonly roads: Roads
  readonly motors: Motors
  readonly folk: Folk
  readonly police: Police
  readonly jobs: Jobs
  readonly spots: Spots
  readonly foot: Player
  readonly sound = new Sound()
  readonly feed: Feed
  readonly effects: Effects
  /** The vehicle the player drives. */
  ride: Motor | null = null
  /** How it ended, and since when. */
  over: { how: 'wasted' | 'busted'; time: number } | null = null
  /** How hard the camera shakes. */
  shake = 0
  /** Where the middle of the screen points. */
  readonly sights = { from: new Vector3(), dir: new Vector3(0, 0, -1) }
  /** Something last hurt the player from there. */
  hurtFrom: (Point & { time: number }) | null = null
  /** Where the player wants to go, set on the big map. */
  pin: Point | null = null
  /** The way there, or to where the job leads. */
  route: Point[] = []
  /** Told when the player is suddenly somewhere else. */
  onMove: () => void = () => {}
  private planned = { x: Infinity, z: Infinity, tx: 0, tz: 0, due: 0 }
  private boarding: { motor: Motor; time: number; jack: boolean } | null = null
  private readonly combat: Combat
  private readonly people: People
  private readonly vehicles: Vehicles
  private readonly lights: StreetLights
  private readonly markers: Markers
  private readonly plans = new Map<Motor, Plan>()
  private readonly loot: (Point & { y: number; money: number; time: number })[] = []
  private readonly previous = new Map<number, Traffic['positions'][number]>()
  private readonly kerbs = new Set<string>()
  private camera?: PerspectiveCamera
  /** Somebody plays, rather than films. */
  private live = false
  private unplaced = false
  private scooter = false
  private honk = 0
  private strike = 0
  private pulled = false
  private stride = 0
  private second = 0
  private throttle = 0
  private readonly bounds

  constructor(
    scene: Scene, data: SceneData, manifest: Manifest, private traffic: Traffic, private fields: Fields, readonly collision: Collision, garage: Garage, crowd: Crowd,
    readonly save = new Save(false),
  ) {
    const { x0, z0, n } = manifest.grid,
      span = n * manifest.tileSize
    this.bounds = { x0: x0 + 6, z0: z0 + 6, x1: x0 + span - 6, z1: 2562 }
    this.roads = new Roads(data)
    this.motors = new Motors(collision, this.bounds, fields, this.roads, traffic)
    this.folk = new Folk(this.roads, collision, fields)
    this.police = new Police(this.roads, collision, this.motors, this.folk)
    this.foot = new Player(collision, fields, this.bounds)
    this.feed = new Feed(save.progress.tips)
    this.effects = new Effects(scene)
    this.markers = new Markers(scene, fields)
    this.spots = new Spots(this.roads, this.folk, collision, this.markers)
    this.combat = new Combat(collision, fields, this.motors, this.folk, this.effects, this.sound)
    this.people = new People(scene, crowd)
    this.vehicles = new Vehicles(scene, fields, garage)
    this.lights = new StreetLights(scene, data, fields, garage)
    this.jobs = new Jobs(this)
    this.foot.ammo = save.progress.ammo
    this.foot.clip = save.progress.clip
    this.motors.onCrash = (crash) => this.crashed(crash)
    this.motors.onBang = (motor) => this.exploded(motor)
    this.folk.onCall = (report) => this.police.call(report)
    this.folk.onPunch = (by) => this.hurt(9, by, 'punch')
    this.folk.onCry = (who, how) => this.cry(who, how)
    this.folk.onStruck = (who, by, speed) => this.ranOver(who, by, speed)
    this.police.onBusted = () => this.end('busted')
    this.police.onFire = (by) => this.shotAt(by)
    this.police.onStars = (stars, before) => {
      if (stars && !before) this.feed.teach('The police are after you. Break out of their sight and stay hidden until the stars stop flashing.')
      if (!stars && before && !this.over) this.feed.say('You lost them')
    }
    this.start()
  }

  /** Whatever the player moves: the vehicle, or themselves. */
  get player() { return this.ride ?? this.foot }
  get kind(): Kind | null { return this.ride?.kind ?? null }
  get mode() { return this.ride ? 'driving' : 'onfoot' }
  get air() { return this.ride ? 0 : this.foot.air }
  get cash() { return this.save.progress.cash }
  /** The player, for everybody else. */
  private get target(): Target {
    const { x, y, z, speed, heading } = this.player
    return { x, y, z, speed, heading, onFoot: !this.ride, down: this.foot.down > 0 || !!this.over }
  }

  // --- Where things are --------------------------------------------------------------------------------------------

  private start() {
    this.ride = this.motors.add('tuktuk', paint, { x: 0, z: 0, heading: 0 })
    this.ride.owned = true
  }
  /** With a seed, the same traffic and people turn up every time. */
  teleport(x: number, z: number, heading?: number, seed?: number, fresh = false) {
    this.honk = 0
    this.planned.x = Infinity
    const near = !fresh && !this.ride && distance(this.foot, { x, z }) < 250
    if (this.ride) this.ride.teleport(x, z, heading)
    this.foot.place(x, z, heading)
    this.onMove()
    if (near) return
    this.traffic.restart(seed)
    this.previous.clear()
    this.plans.clear()
    this.kerbs.clear()
    this.loot.length = 0
    this.effects.clear()
    this.collision.movers = []
    this.motors.clear(this.ride)
    this.folk.reset(seed)
    if (seed !== undefined) {
      this.vehicles.rest()
      this.people.rest()
    }
    this.scooter = false
  }
  /** A new start: in the tuk-tuk, healthy and unknown to the police. */
  reset() {
    this.jobs.clear()
    this.police.reset()
    this.over = this.boarding = null
    this.foot.heal()
    this.motors.clear()
    this.start()
  }
  /** Whether the player could notice something there. */
  readonly seen = (p: Point) => {
    const { camera } = this
    if (!camera) return true
    const eye = camera.position, far = Math.hypot(p.x - eye.x, p.z - eye.z)
    if (far > 230) return false
    return frustum.containsPoint(spot.set(p.x, (this.player.y ?? 0) + 1, p.z)) && this.collision.clear(eye.x, eye.z, p.x, p.z) === 1
  }

  // --- What the player does ----------------------------------------------------------------------------------------

  horn() {
    if (this.ride) this.honk = 0.42
  }
  jump() {
    if (!this.ride && !this.boarding) this.foot.jump()
  }
  wield(weapon: Weapon) {
    if (this.foot.weapon === weapon || this.over) return
    this.foot.weapon = weapon
    this.foot.reloading = 0
    this.feed.call(weapon === 'pistol' ? 'Pistol' : 'Fists')
    if (weapon === 'pistol') this.feed.teach('Hold the right mouse button to aim and press the left one to shoot. Gunshots bring the police.', 'Tap Aim, then Shoot. Gunshots bring the police.')
  }
  reload() {
    if (!this.foot.armed || this.foot.reloading > 0 || this.foot.clip === CLIP || !this.foot.ammo) return
    this.foot.reload()
    this.sound.play('reload')
  }

  private nearest() {
    const p = this.foot
    let best: Motor | Traffic['positions'][number] | undefined, gap = 2.7
    for (const c of [...this.motors.list, ...this.motors.others]) {
      if (Math.abs(c.y - p.y) > 2 || ('wreck' in c && (c.wreck || c.fuse < Infinity))) continue
      const spec = handling[c.kind], dx = p.x - c.x, dz = p.z - c.z, dot = dx * Math.sin(c.heading) - dz * Math.cos(c.heading)
      const d = distance(p, along(c, c.heading, Math.max(-spec.span, Math.min(spec.span, dot)))) - spec.radius
      if (d < gap && this.collision.clear(p.x, p.z, c.x, c.z) === 1) {
        gap = d
        best = c
      }
    }
    return best
  }
  /** Get in or out. */
  interact() {
    if (this.over || this.boarding || this.foot.down || this.jobs.hold) return
    if (this.ride) return this.getOut()
    const c = this.nearest()
    if (!c) return this.feed.say('No vehicle within reach', 2)
    if (Math.abs(c.speed) > 6) return this.feed.say('It is moving too fast', 2)
    const motor = 'spec' in c ? c : this.motors.loosen(c.id)
    if (!motor) return
    this.boarding = { motor, time: 0, jack: !!motor.driver }
    if (motor.pilot) motor.pilot = pilot('wait')
    this.plans.delete(motor)
  }
  /** Walk up to the door, throw out whoever sits there, and take their place. */
  private board(dt: number) {
    const b = this.boarding!, { motor: m, jack } = b, { foot } = this, before = b.time
    if (!before && !jack) this.door(m, 'open')
    b.time += dt
    const door = along(m, m.heading, 0.1, m.spec.radius + 0.35), far = distance(foot, door)
    if (m.wreck || foot.down || far > 7) { this.boarding = null; return }
    m.speed *= Math.exp(-dt * 6)
    const step = Math.min(far, dt * 6.5)
    if (far > 0.05) {
      foot.x += ((door.x - foot.x) / far) * step
      foot.z += ((door.z - foot.z) / far) * step
    }
    foot.heading = bearing(foot, m)
    foot.speed = far > 0.1 ? 3.4 : 0
    if (far > 0.4 && b.time < 1.2) { b.time = Math.min(b.time, 0.3); return }
    if (jack && before < 0.45 && b.time >= 0.45) {
      const officer = m.driver?.role === 'officer', who = this.folk.spill(m, 1)
      this.door(m, 'open')
      if (who) {
        this.folk.knock(who, m, 2.6, 0)
        if (Math.random() < 0.3 && !foot.armed) who.then = 'fight'
        if (officer) this.police.charge('carjacking', m)
        else this.police.crime('carjacking', m, who)
      }
    }
    if (b.time < (jack ? 1.05 : 0.5)) return
    this.boarding = null
    if (m.siren || m.kind === 'police') this.police.lose(m)
    if (!jack && !m.owned) this.police.crime('theft', m)
    m.pilot = m.driver = null
    m.guests = undefined
    m.owned = true
    this.ride = m
    foot.punch = foot.speed = 0
    foot.aiming = false
    this.door(m, 'door')
    this.feed.call(m.spec.label)
    if (m.kind === 'tuktuk' && !this.jobs.active) this.feed.teach('Press [T] in a tuk-tuk to take fares. Yellow markers are other jobs.', 'Tap Take fares to pick people up. Yellow markers are other jobs.')
    // Too many old ones about: the first ones may go.
    this.motors.list.filter((o) => o.owned && o !== m).slice(0, -5).forEach((o) => { o.owned = false; o.grudge = 0 })
  }
  getOut() {
    const m = this.ride
    if (!m) return
    let exit: Point | undefined
    for (const end of [0, -m.spec.span, m.spec.span, m.spec.span + m.spec.radius + 0.6]) {
      for (const side of [1, -1]) {
        const at = along(m, m.heading, end, end > m.spec.span ? 0 : side * (m.spec.radius + 0.6))
        if (this.collision.circle(at.x, at.z, 0.34, m.y) || this.collision.clear(m.x, m.z, at.x, at.z) < 1) continue
        exit = at
        break
      }
      if (exit) break
    }
    if (!exit) return this.feed.say('Both sides are blocked', 2)
    const { pace, vx, vz } = m
    this.ride = null
    this.honk = 0
    this.foot.place(exit.x, exit.z, m.heading, m.y)
    this.door(m, 'open')
    this.door(m, 'door', 0.55)
    if (pace < 6.5) return
    // Out of a moving vehicle.
    this.foot.knock({ x: exit.x - vx, z: exit.z - vz }, pace * 0.7, 1.2)
    this.hurt((pace - 5) * 2.2, m)
  }
  /** E: whatever the prompt offers, or the horn. */
  use() {
    if (this.over || this.boarding) return
    const { here } = this.jobs, till = this.ride ? undefined : this.spots.at(this.foot), { progress } = this.save
    if (here) return this.jobs.begin(here.id)
    if (till?.kind === 'atm') {
      if (!progress.cash) return
      progress.bank += progress.cash
      this.feed.say(`LKR ${progress.cash.toLocaleString('en-US')} is safe in the bank`)
      progress.cash = 0
      this.sound.play('cash')
      return this.save.write()
    }
    if (till?.kind === 'ammo') {
      if (progress.cash + progress.bank < PRICE) return this.feed.say('Not enough money')
      const paid = Math.min(progress.cash, PRICE)
      progress.cash -= paid
      progress.bank -= PRICE - paid
      this.foot.ammo += ROUNDS
      this.sound.play('reload')
      return this.save.write()
    }
    this.horn()
  }
  /** T: start or stop taking fares. */
  fares() {
    if (this.over || this.jobs.hold) return
    if (this.jobs.active === 'fares') {
      this.jobs.clear()
      this.feed.say('Done with fares for now')
    } else if (this.jobs.active) this.feed.say('Finish what you are doing first')
    else if (this.kind !== 'tuktuk') this.feed.say('You need a tuk-tuk for that')
    else if (this.police.stars) this.feed.say('Not with the police behind you')
    else this.jobs.begin('fares')
  }
  earn(money: number, safe = false) {
    if (safe) this.save.progress.bank += money
    else this.save.progress.cash += money
    this.sound.play('cash')
  }

  private prompt() {
    const { here } = this.jobs
    if (this.over || this.boarding) return ''
    if (here) return `Press [E] to start ${here.id === 'race' ? 'the Galle Road Run' : here.id === 'fares' ? 'taking fares' : here.id === 'order' ? 'a car order' : 'the Pettah pickup'}`
    if (this.ride) return this.ride.fuse < Infinity ? 'Press [F] to get out!' : ''
    const till = this.spots.at(this.foot), { cash, bank } = this.save.progress
    if (till?.kind === 'atm') return cash ? `Press [E] to pay in LKR ${cash.toLocaleString('en-US')}` : 'You have no cash to pay in'
    if (till?.kind === 'ammo') return cash + bank < PRICE ? `${ROUNDS} rounds cost LKR ${PRICE}` : `Press [E] to buy ${ROUNDS} rounds for LKR ${PRICE}`
    return ''
  }

  // --- Trouble -----------------------------------------------------------------------------------------------------

  hurt(damage: number, by: Point, noise?: 'punch') {
    const { foot } = this
    if (this.over || damage <= 0) return
    foot.hp -= damage
    if (foot.calm > 0.7) this.sound.play('hurt', 0.5 + Math.min(0.5, damage / 30))
    foot.calm = 0
    this.hurtFrom = { x: by.x, z: by.z, time: 0 }
    this.shake = Math.min(1, this.shake + damage * 0.012)
    if (noise) this.sound.play(noise)
    if (foot.hp <= 0) this.end('wasted')
  }
  private end(how: 'wasted' | 'busted') {
    if (this.over) return
    const { foot, feed, ride, jobs } = this, lost = this.save.progress.cash
    this.over = { how, time: 0 }
    foot.aiming = false
    if (how === 'wasted') {
      foot.hp = 0
      if (!ride) foot.knock(this.hurtFrom ?? foot, 2.5, 60)
    } else if (ride) this.getOut()
    jobs.fail(how === 'wasted' ? 'You were wasted' : 'You were arrested')
    feed.prompt = feed.line = ''
    feed.show({ title: how === 'wasted' ? 'Wasted' : 'Busted', tone: how, lines: lost ? [`You lost LKR ${lost.toLocaleString('en-US')} in cash`] : [] }, LINGER)
    this.save.progress.cash = 0
    this.save.write()
    this.sound.play('fail')
    feed.teach('Cash you carry is gone when you are wasted or busted. Pay it in at a cash machine to keep it.')
  }
  private wake() {
    const { how } = this.over!
    this.police.reset()
    this.ride = null
    this.motors.clear()
    const door = this.roads.kerb(how === 'wasted' ? hospital : station, -1.4)
    this.teleport(door.x, door.z, door.heading, undefined, true)
    this.foot.heal()
    this.over = null
    this.unplaced = true
  }

  /** Somebody comes to their senses after a crash. */
  private rattle(m: Motor, blow: number) {
    if (!m.driver || m.driver.role === 'officer' || m === this.ride) return
    const roll = Math.random(), scared = this.police.stars > 1 || this.foot.armed
    m.pilot = pilot('wait')
    m.grudge = 0
    const what = blow < 2.4 ? 'leave' : scared ? 'flee' : blow < 6 ? (roll < 0.5 ? 'leave' : roll < 0.75 ? 'fight' : 'call') : roll < 0.4 ? 'flee' : roll < 0.7 ? 'fight' : 'call'
    this.plans.set(m, { due: 0.7 + Math.random() * 0.9 + Math.min(1.5, blow * 0.12), what })
  }
  private react(dt: number) {
    for (const [m, plan] of this.plans) {
      if (!m.driver || m.wreck || !this.motors.list.includes(m)) { this.plans.delete(m); continue }
      if ((plan.due -= dt) > 0) continue
      this.plans.delete(m)
      if (plan.what === 'leave' || plan.what === 'flee') {
        m.pilot = plan.what === 'leave' ? pilot('leave', 9) : pilot('flee', 17)
        if (plan.what === 'leave' && distance(m, this.player) < 30) m.honk = 0.5
        continue
      }
      const who = this.folk.spill(m)
      this.door(m, 'open')
      this.door(m, 'door', 0.6)
      if (!who) continue
      if (plan.what === 'fight' && !this.ride && distance(who, this.foot) < 16) this.folk.set(who, 'fight', 14)
      else {
        who.report = { crime: 'crash', at: { x: m.x, z: m.z }, told: false, time: 0 }
        this.folk.set(who, 'call', 4)
      }
    }
  }
  /** Tuk-tuks, buses and bikes have none. */
  private door(m: Motor, noise: 'open' | 'door', delay = 0) { if (hasDoors(m.kind)) this.sound.play(noise, 1, { x: m.x, z: m.z }, delay) }
  private cry(who: Person, how: 'scream' | 'gasp' | 'groan') {
    if (distance(who, this.player) > 40) return
    const man = who.role === 'officer' || looks[persona(who.as, who.role).look] === 'man'
    if (how === 'gasp' && man) return // only women were recorded gasping
    this.sound.play(how === 'gasp' ? 'gasp' : how === 'groan' && man ? 'hurt' : man ? 'man' : 'woman', 1, who)
  }

  private crashed({ a, b, blow, at }: Crash) {
    const { ride } = this, mine = !!ride && (a === ride || b === ride), y = this.fields.rise(at.x, at.z, a.y) + 0.6
    this.sound.play('crash', Math.min(1.2, blow / 7), mine ? undefined : at)
    if (blow > 2.2 && distance(at, this.player) < 120) this.effects.sparks(at.x, y, at.z, Math.min(18, Math.round(blow * 1.6)), a.vx, a.vz)
    for (const m of [a, b]) if (m && m !== ride) this.rattle(m, blow)
    if (!mine) return
    this.shake = Math.min(1, this.shake + blow * 0.06)
    this.jobs.bumped(blow)
    const other = a === ride ? b : a
    if (other && blow > 1.8) {
      if (other.driver?.role === 'officer') { if (blow > 2.6 && ride.pace > 2) this.police.charge('assault on an officer', at) }
      else if (blow > 3.4 && other.driver) this.police.crime('crash', at)
      if (blow > 5) this.folk.scare(at, 14, 2.5)
    }
    const two = bike(ride.kind)
    if (blow > 7) this.hurt((blow - 7) * (two ? 3.6 : 2.4), at)
    if (two && blow > 6.5 && !this.over && this.ride) {
      const { vx, vz } = ride
      this.getOut()
      this.foot.knock({ x: this.foot.x - vx, z: this.foot.z - vz }, Math.min(8, blow * 0.6), 1.6)
    }
  }
  private ranOver(who: Person, by: Motor, speed: number) {
    this.sound.play('punch', Math.min(1.3, 0.4 + speed / 12), who)
    if (by !== this.ride) return
    this.shake = Math.min(1, this.shake + 0.1)
    this.jobs.bumped(speed * 0.5)
    this.wrong(who, 'hit and run')
  }
  /** The player hurt somebody. */
  private wrong(who: Person, crime: 'hit and run' | 'assault') {
    const dead = who.hp <= 0
    if (dead) this.drop(who)
    if (who.role === 'officer') this.police.charge(dead ? 'killing an officer' : 'assault on an officer', who)
    else this.police.crime(dead ? 'killing' : crime, who, who)
  }
  private drop(who: Person) {
    if (!who.purse) return
    this.loot.push({ x: who.x + 0.4, z: who.z + 0.3, y: who.y, money: who.purse, time: 0 })
    who.purse = 0
  }
  private exploded(m: Motor) {
    const p = this.player, near = Math.max(0, 1 - distance(m, p) / 90) ** 1.6
    this.sound.play('boom', 1, m)
    this.shake = Math.min(1, this.shake + near)
    const guilty = m.owned || m.grudge < 30
    for (const [who] of this.combat.blast(m)) if (guilty) this.wrong(who, 'assault')
    if (guilty) this.police.crime('explosion', m)
    if (this.ride === m) return this.hurt(500, m)
    const share = this.combat.share(m, p)
    if (!share) return
    if (!this.ride) this.foot.knock(m, 4 + share * 6, 1.8)
    this.hurt(share * 120, m)
  }
  /** An officer shoots at the player. */
  private shotAt(by: Person | Motor) {
    const { ride, player } = this, far = distance(by, player), ground = this.fields.height(by.x, by.z, by.y)
    if (this.over) return
    const h = bearing(by, player), out = 'spec' in by ? along(by, h, by.spec.radius + 0.3) : along(by, h, 0.7, 0.12)
    from.set(out.x, by.y + ground + ('spec' in by ? 1.25 : 1.45), out.z)
    const hits = Math.random() < Math.max(0.07, 0.6 - far / 75 - Math.min(0.3, player.speed * 0.016)) * ('spec' in by ? 0.6 : 1), miss = hits ? 0 : 1.1
    spot.set(player.x + (Math.random() - 0.5) * miss * 2, player.y + 1.1 + (Math.random() - 0.3) * miss, player.z + (Math.random() - 0.5) * miss * 2)
    dir.subVectors(spot, from).normalize()
    const mark = this.combat.ray(from, dir, by, 0.4)
    if (hits) Object.assign(mark, { t: far - (ride ? ride.spec.radius : 0.2), wall: false })
    this.combat.shot(from, dir, mark, by)
    if (!hits) return
    if (ride) {
      ride.hurt(24)
      if (Math.random() < (bike(ride.kind) || ride.kind === 'tuktuk' ? 0.6 : 0.3)) this.hurt(5, by)
    } else this.hurt(8, by)
  }

  // --- Weapons -----------------------------------------------------------------------------------------------------

  private attack(dt: number, input: Input) {
    const { foot, ride } = this, fresh = input.fire && !this.pulled
    this.pulled = input.fire
    if (this.strike > 0 && (this.strike -= dt) <= 0) this.land()
    if (this.boarding || foot.down || !input.fire || foot.cooldown > 0) return
    if (!foot.armed) {
      if (ride || foot.punch > 0) return
      foot.swing()
      foot.cooldown = 0.42
      this.strike = 0.17
      const near = [...this.folk.all()].filter((who) => distance(who, foot) < 2.2 && who.mood !== 'down').sort((a, b) => distance(a, foot) - distance(b, foot))[0]
      if (near) foot.heading += angle(bearing(foot, near), foot.heading) * 0.8
      return
    }
    if (foot.reloading > 0 || (ride && ride.kind === 'ctb-bus')) return
    if (!foot.clip) {
      if (fresh) this.sound.play('click')
      this.reload()
      if (!foot.ammo && fresh) this.feed.say('Out of ammunition', 2)
      return
    }
    if (!fresh && foot.cooldown > -0.14) return // holding it down is slower
    foot.clip--
    foot.cooldown = 0.17
    foot.recoil()
    this.shoot()
  }
  private shoot() {
    const { foot, ride, sights } = this, p = this.player, skip = ride ?? foot
    // From the eye to what is in the middle of the screen, then from the muzzle to there.
    const reach = this.combat.ray(sights.from, sights.dir, skip, Math.hypot(sights.from.x - p.x, sights.from.z - p.z) * 0.9)
    spot.copy(sights.from).addScaledVector(sights.dir, reach.t)
    const h = bearing(p, spot), base = ride ? along(ride, h, ride.spec.radius + 0.35) : foot.muzzle(h, foot.aiming ? Math.asin(sights.dir.y) : 0)
    from.set(base.x, 'y' in base ? (base.y as number) : p.y + this.fields.height(p.x, p.z, p.y) + 1.2, base.z)
    dir.subVectors(spot, from).normalize()
    const loose = foot.aiming ? 0.004 : 0.022
    dir.x += (Math.random() - 0.5) * loose
    dir.y += (Math.random() - 0.5) * loose
    dir.z += (Math.random() - 0.5) * loose
    dir.normalize()
    const mark = this.combat.ray(from, dir, skip)
    this.combat.shot(from, dir, mark)
    this.shake = Math.min(1, this.shake + 0.08)
    this.folk.scare(foot, 42, 7, 0.25)
    this.police.crime('gunfire', p)
    const { person, traffic } = mark
    if (person) {
      const head = from.y + dir.y * mark.t - person.y > 1.5, damage = head ? 130 : 46
      if (person.hp > damage && person.mood !== 'down' && Math.random() < 0.45) {
        person.hp -= damage
        this.cry(person, 'groan')
        this.folk.flee(person, p, 9)
      } else this.folk.knock(person, from, 1.6, damage)
      this.wrong(person, 'assault')
    }
    const motor = mark.motor ?? (traffic && this.motors.loosen(traffic.id))
    if (motor) {
      motor.hurt(62)
      motor.grudge = 0
      if (motor.driver && motor.driver.role !== 'officer') this.plans.set(motor, { due: 0.25, what: 'flee' })
      if (motor.driver?.role === 'officer') this.police.charge('assault on an officer', p)
    }
  }
  /** The fist arrives. */
  private land() {
    const { foot } = this, who = this.combat.swing(foot)
    if (!who) {
      const car = this.motors.list.find((m) => m.gap(foot) < 0.8)
      if (car) { car.dent(foot, 2.4); car.hurt(6); this.sound.play('crash', 0.25) }
      return
    }
    const damage = 24 + Math.random() * 8, knocks = who.hp <= damage + 22 || Math.random() < 0.3
    if (knocks) this.folk.knock(who, foot, 2.4, damage)
    else {
      this.cry(who, 'groan')
      who.hp -= damage
      who.x += Math.sin(foot.heading) * 0.25
      who.z -= Math.cos(foot.heading) * 0.25
      if (who.role !== 'officer') { if (who.mood === 'fight' || who.id % 3 === 0) { if (who.mood !== 'fight') this.folk.set(who, 'fight', 14) } else this.folk.flee(who, foot, 8) }
    }
    if (who.id % 3 === 0) who.then = 'fight'
    this.wrong(who, 'assault')
  }
  /** People put their hands up when somebody points a gun at them. */
  private threaten() {
    const { foot, sights } = this
    if (!foot.aiming) return
    for (const who of this.folk.all()) {
      const far = distance(who, foot)
      if (far > 15 || who.role === 'officer' || !this.folk.up(who) || who.mood === 'yield') continue
      if (Math.abs(angle(bearing(sights.from, who), Math.atan2(sights.dir.x, -sights.dir.z))) > 0.06 + 0.35 / far || this.collision.clear(foot.x, foot.z, who.x, who.z) < 1) continue
      this.folk.set(who, 'yield', 2.5 + Math.random() * 1.5)
      who.report ??= { crime: 'assault', at: { x: foot.x, z: foot.z }, told: false, time: 0 }
      who.then = 'call'
    }
  }

  // --- Time --------------------------------------------------------------------------------------------------------

  /** One fixed step of everything the player can feel. `yaw` is where the camera looks. */
  step(dt: number, input: Input, yaw: number) {
    const { foot, jobs } = this
    this.live = true
    if (this.unplaced) this.settle()
    if (this.over) {
      this.over.time += dt
      input = { throttle: 0, steer: 0, brake: true, sprint: false, aim: false, fire: false }
      if (this.over.how === 'wasted') foot.collapse(dt)
      if (this.over.time > LINGER) return this.wake()
    }
    if (jobs.hold) input = { ...input, throttle: 0, brake: true }
    this.throttle = input.throttle
    foot.rest(dt)
    this.attack(dt, input)
    if (this.boarding) this.board(dt)
    else if (!this.ride) foot.step(dt, input, yaw, Math.asin(this.sights.dir.y))
    this.motors.step(dt, this.ride, input)
    if (this.ride) Object.assign(foot, { x: this.ride.x, z: this.ride.z, y: this.ride.y })
    else this.trample()
    this.roads.constrain(this.player)
  }
  /** Vehicles that run into the player on foot. */
  private trample() {
    const { foot } = this
    for (const m of this.motors.list) {
      if (m.pace < 1.5 || Math.abs(m.y - foot.y) > 2 || m === this.boarding?.motor || distance(m, foot) > 9) continue
      const gap = m.gap(foot)
      if (gap > 0.34 || foot.down > 1.2) continue
      const spine = m.spine(foot), h = bearing(spine, foot), into = Math.sin(h) * m.vx - Math.cos(h) * m.vz
      foot.x += Math.sin(h) * (0.34 - gap)
      foot.z -= Math.cos(h) * (0.34 - gap)
      if (into < 3) continue
      foot.knock(spine, into * 0.7, 1.4)
      this.hurt((into - 3) * 5.5, m, 'punch')
    }
  }
  /** Woken up somewhere the map had not loaded yet: find the pavement. */
  private settle() {
    const { foot } = this, kerb = this.roads.kerb(foot), at = this.folk.waitingSpot(kerb, kerb.heading)
    foot.place(at.x, at.z, bearing(at, kerb))
    this.unplaced = false
  }

  /** Vehicles left at the side of the road, always the same ones in the same places. */
  private parkUp() {
    const p = this.player
    let waiting = this.motors.list.filter((m) => !m.owned && !m.driver && m.grudge === Infinity).length
    for (const line of this.roads.segments) {
      if (waiting >= 9) return
      const far = distance(line.a, p)
      if (far > 190 || far < 25 || line.length < 16 || line.a.z > 1300) continue
      const key = `${line.a.x.toFixed()},${line.a.z.toFixed()}`, luck = Math.abs(Math.imul(Math.round(line.a.x * 13 + line.a.z * 7), 0x9e3779b1)) >>> 8
      if (luck % 3 || this.kerbs.has(key)) continue
      const kind = (['scooter', 'tuktuk', 'scooter', 'hatch', 'tuktuk', 'sedan', 'van'] as const)[(luck >> 4) % 7], { radius, span } = handling[kind], side = luck & 1024 ? 1 : -1
      const at = along(line.a, line.heading, line.length * (0.3 + ((luck >> 5) % 40) / 100), side * (line.half + radius + 0.12))
      const ends = [0, -span, span].map((d) => along(at, line.heading, d))
      if (ends.some((e) => this.collision.circle(e.x, e.z, radius + 0.1)) || !this.fields.sidewalk(at.x, at.z) || this.seen(at) || this.motors.list.some((m) => distance(m, at) < 6)) continue
      this.kerbs.add(key)
      this.motors.add(kind, COLOURS[(luck >> 7) % COLOURS.length], { ...at, heading: line.heading + (side > 0 ? Math.PI : 0) })
      waiting++
    }
  }
  private placeScooter() {
    const p = this.player
    // Park a scooter within walking distance, on a clear patch by the kerb.
    for (const side of [1, -1])
      for (let d = 4; d < 14; d += 2)
        for (let s = 3; s <= 14; s++) {
          const at = along(p, p.heading, d, s * side)
          if (!this.fields.sidewalk(at.x, at.z) || this.collision.circle(at.x, at.z, 1) || this.collision.clear(p.x, p.z, at.x, at.z) < 1)
            continue
          this.motors.add('scooter', '#1b7d9c', { ...at, heading: p.heading })
          return
        }
  }

  /** Seat a driver and, if `guests` is a number to pick them by, some passengers. `id` is the vehicle's, `first` the driver's. */
  private seat(id: number, first: number, kind: Kind, who: Role | 'player' | 'officer', dt: number, guests?: number, does?: Act, as = first) {
    const { vehicles, people } = this, seat = vehicles.seat(id, kind, 'driver')
    if (!seat) return
    people.sit(first, who, kind, seat, dt, true, 0, does, as)
    if (guests === undefined) return
    const takes = (n: number, of: number) => (Math.imul(guests * 31 + n * 7 + 3, 0x9e3779b1) >>> 16) % of
    const ride = (name: string, n: number, aside: number) => {
      const place = vehicles.seat(id, kind, name)
      if (place) people.sit(first + n, 'street', kind, place, dt, false, aside, undefined, as + n)
    }
    if (kind === 'ctb-bus')
      for (let row = 0; row < 7; row++) {
        const aisle = row % 2 || row === 6 ? -0.44 : 0.44 // from the window
        if (takes(row, 5)) ride(`passenger${row}`, 1 + row * 2, aisle * 0.02)
        if (!takes(row + 9, 3)) ride(`passenger${row}`, 2 + row * 2, aisle)
      }
    else if (kind === 'tuktuk') {
      const number = [0, 1, 1, 2, 2][takes(0, 5)]
      for (let n = 0; n < number; n++) ride('passenger', 1 + n, number === 1 ? 0.12 : n ? 0.26 : -0.26)
    } else if (!takes(0, 3)) ride('passenger', 1, 0)
  }

  update(dt: number, now: number, camera: PerspectiveCamera, night: number) {
    const { traffic, police, vehicles, fields, people, motors, folk, effects, foot, feed, jobs, live } = this
    this.camera = camera
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    if (!this.scooter) {
      this.placeScooter()
      this.scooter = true
    }
    const p = this.player, { ride } = this
    this.honk -= dt
    if (ride && this.honk > 0) ride.honk = 0.1
    if (live) {
      feed.update(dt)
      if (!this.over) jobs.update(dt)
      feed.prompt = this.prompt()
      police.update(dt, this.target, ride, this.seen)
      this.guide(dt)
      this.react(dt)
      this.threaten()
      this.shake = Math.max(0, this.shake - dt * 1.9)
      if (this.hurtFrom && (this.hurtFrom.time += dt) > 1.1) this.hurtFrom = null
      if ((this.second -= dt) < 0) {
        this.second = 1
        this.spots.settle(p)
        this.parkUp()
        motors.tidy(p, this.seen, ride)
        Object.assign(this.save.progress, { ammo: foot.ammo, clip: foot.clip })
      }
    }

    // --- Traffic and everything else on wheels
    const lying = [...folk.all()].filter((who) => who.mood === 'down' && distance(who, p) < 60).slice(0, 5)
    traffic.obstacles = [...motors.list.filter((m) => m !== ride && distance(m, p) < 260), ...lying.map((who) => ({ x: who.x, y: who.y, z: who.z, heading: who.heading, speed: 0, kind: 'scooter' as const }))]
    traffic.update(dt, ride ? ride.car : p, camera)
    motors.others = traffic.positions
    vehicles.begin(camera)
    for (const c of motors.others) {
      const prev = this.previous.get(c.id) ?? c, { base, lock } = handling[c.kind]
      const steer = Math.atan((base * angle(c.heading, prev.heading)) / Math.max(0.1, c.speed * dt))
      vehicles.draw(c.id, { ...c, steer: Math.max(-lock, Math.min(lock, steer)), braking: c.speed < prev.speed - 0.02 }, dt)
      this.previous.set(c.id, c)
    }
    const movers: number[] = this.collision.movers = []
    const block = (c: Point & { y: number; heading: number }, { span, radius }: { span: number; radius: number }) => {
      if (Math.abs(c.y - p.y) > 2 || distance(c, p) > 60) return
      for (let n = Math.ceil(span / radius), i = 0; i <= n; i++) {
        const q = along(c, c.heading, span * ((2 * i) / n - 1))
        movers.push(q.x, q.z, radius)
      }
    }
    for (const c of motors.others) block(c, handling[c.kind])
    for (const m of motors.list) {
      if (distance(p, m) > 300) continue
      vehicles.draw(-10 - m.id, m.car, dt, { flashing: m.siren || (m === ride && m.kind === 'police'), dents: m.dents, burnt: m.wreck })
      if (m !== ride && m !== this.boarding?.motor) block(m, m.spec)
      if (live) this.trail(m, dt)
    }
    vehicles.finish()

    // --- People
    people.begin(camera)
    if (ride) {
      const h = Math.atan2(this.sights.dir.x, -this.sights.dir.z), does = foot.armed && foot.raised > 0 ? { gun: true, aim: { pitch: Math.asin(this.sights.dir.y), twist: angle(h, ride.heading), kick: foot.act?.aim?.kick ?? 0 } } : undefined
      this.seat(-10 - ride.id, 0, ride.kind, 'player', dt, undefined, does)
      const seat = jobs.aboard !== null && vehicles.seat(-10 - ride.id, ride.kind, 'passenger')
      if (seat) people.sit(FARE, 'street', ride.kind, seat, dt, false, 0, undefined, jobs.aboard!)
    } else people.walk(0, 'player', { x: foot.x, y: foot.y + fields.height(foot.x, foot.z, foot.y), z: foot.z, heading: foot.heading, speed: foot.speed, air: foot.air, act: foot.act }, dt)
    for (const c of motors.others) this.seat(c.id, 1000 + c.id * 20, c.kind, c.kind === 'tuktuk' ? 'tuk' : 'wheel', dt, c.id)
    for (const m of motors.list) {
      if (!m.driver || distance(p, m) > 300) continue
      this.seat(-10 - m.id, m.driver.id, m.kind, m.driver.role, dt, m.guests, undefined, m.driver.as)
      const mate = police.units.find((u) => u.motor === m && u.aboard > 1) && vehicles.seat(-10 - m.id, m.kind, 'passenger')
      if (mate) people.sit(m.driver.id + 1, 'officer', m.kind, mate, dt, false, 0, undefined, m.driver.as + 1)
    }
    folk.update(dt, this.target, live ? motors.list : [], live && this.honk > 0, people, this.seen)
    people.finish()

    // --- Lights and noise
    const signs = live ? this.signs(dt) : []
    this.markers.update(now, p, signs)
    effects.update(dt)
    const others = [...motors.others, ...motors.list.filter((m) => m !== ride && m.driver)], sirens = motors.list.filter((m) => m.siren && m.driver)
    this.lights.update(night, p, ride?.car ?? null, others, sirens)
    if (!live) return
    if (!ride && foot.speed > 1 && !foot.air && (this.stride += foot.speed * dt) > 1.25) { this.stride = 0; this.sound.play('step') }
    const { elements: e } = camera.matrixWorld, horn = motors.list.filter((m) => m.honk > 0).sort((a, b) => distance(a, p) - distance(b, p))[0]
    this.sound.update({
      car: ride && !ride.wreck ? ride : null,
      throttle: this.throttle,
      horn: horn ? { kind: horn.kind, at: horn === ride ? undefined : horn } : null,
      siren: Math.max(0, ...sirens.filter((m) => m !== ride).map((m) => 1 - distance(m, p) / 210)),
      coastal: p.x < 170 || p.z > 1740,
      ear: { x: camera.position.x, z: camera.position.z, heading: Math.atan2(-e[8], e[10]) },
      others: [...motors.others, ...motors.list.filter((m) => m !== ride && m.driver && !m.wreck).map(({ id, kind, x, z, speed }) => ({ id: -10 - id, kind, x, z, speed }))],
    })
  }

  /** Smoke, flames, dust and rubber. */
  private trail(m: Motor, dt: number) {
    const { effects, fields } = this
    if (distance(m, this.player) > 130) return
    const y = fields.rise(m.x, m.z, m.y) + 0.8, nose = along(m, m.heading, (m.kind === 'ctb-bus' || m.kind === 'van' || m.kind === 'tuktuk' ? -0.75 : 0.75) * (m.spec.span + m.spec.radius))
    if (m.smokes && Math.random() < dt * (m.hp < m.full * 0.15 ? 26 : 11)) effects.smoke(nose.x, y, nose.z, m.hp < m.full * 0.15)
    if (m.fuse < Infinity && Math.random() < dt * 60) effects.fire(nose.x, y, nose.z, 1.1)
    if (m.wreck && m.grudge < 1e4 && Math.random() < dt * 9) { effects.fire(m.x, y - 0.2, m.z, 1); effects.smoke(m.x, y + 0.6, m.z, true) }
    for (const side of [-1, 1]) {
      const wheel = along(m, m.heading, -m.spec.base / 2, bike(m.kind) ? 0 : side * m.spec.radius * 0.82), id = `${m.id}${side}`
      if (!m.sliding || m.pace < 2) { effects.lift(id); continue }
      const ground = fields.rise(wheel.x, wheel.z, m.y) + fields.height(wheel.x, wheel.z, m.y)
      effects.skid(id, wheel.x, ground, wheel.z, Math.atan2(m.vx, -m.vz))
      if (Math.random() < dt * 20) effects.screech(wheel.x, ground, wheel.z)
    }
  }
  /** Rings of light, and money to pick up. */
  private signs(dt: number): Marker[] {
    const { jobs, spots, loot, ride, foot } = this
    for (let i = loot.length - 1; i >= 0; i--) {
      const l = loot[i]
      if ((l.time += dt) > LOOT) loot.splice(i, 1)
      else if (!ride && !this.over && distance(l, foot) < 1.1) {
        loot.splice(i, 1)
        this.earn(l.money)
      }
    }
    if (this.police.stars && !jobs.active) return loot.map((l) => ({ ...l, color: '#6fe08a', r: 0.32 }))
    return [
      ...jobs.markers,
      ...loot.map((l) => ({ ...l, color: '#6fe08a', r: 0.32 })),
      ...spots.list.filter((s) => s.ready && s.kind === 'ammo').map((s) => ({ x: s.x, z: s.z, color: '#ff8a5c', r: 0.7, arrow: true })),
    ]
  }
  /** Metres left on the route, 0 without one. */
  get wayLeft() {
    let sum = 0
    for (const [i, p] of this.route.entries()) sum += distance(p, i ? this.route[i - 1] : this.player)
    return sum
  }
  /** Keep the route up to date, but never plan it more than twice a second. */
  private guide(dt: number) {
    const { player, planned } = this
    if (this.pin && !this.jobs.target && distance(this.pin, player) < 14) this.pin = null
    if ((planned.due -= dt) > 0) return
    this.plan()
  }
  /** Find the way now, if it has changed. */
  plan(goal = this.jobs.target ?? this.pin) {
    const { player, planned } = this
    if (!goal) { this.route = []; planned.x = Infinity; return }
    if (distance(planned, player) < 9 && Math.hypot(planned.tx - goal.x, planned.tz - goal.z) < 4) return
    Object.assign(planned, { x: player.x, z: player.z, tx: goal.x, tz: goal.z, due: 0.5 })
    const way = this.roads.route(player, goal, !this.ride)
    // The nearest node may be behind the player.
    while (way.length > 2 && distance(way[1], player) < distance(way[0], way[1])) way.shift()
    this.route = way
  }
  /** What the area is called. */
  get district() { return districtAt(this.player.x, this.player.z) }
}
