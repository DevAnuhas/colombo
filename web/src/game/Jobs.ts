import type { Pedestrians } from './Pedestrians'
import type { Kind } from './Handling'
import { along, circuit, distance, type Point, type Roads } from './Roads'

const destinations = [
  { name: 'Fort Station', x: 562, z: -781 },
  { name: 'Pettah · Red Mosque', x: 759, z: -1274 },
  { name: 'Lotus Tower', x: 1471, z: 58 },
  { name: 'Beira Lake', x: 1124, z: 1102 },
  { name: 'Galle Face', x: 75, z: 426 },
]
export type Job = 'hustle' | 'run'
export class Jobs {
  cash = 0
  active: Job | null = null
  objective = ''
  message = ''
  target?: Point
  /** Waiting to be picked up. */
  passenger?: Point
  route: Point[] = []
  remaining = 0
  private markerTime = 0
  private stop = -1
  private fare = 0
  private bonus = 0
  private runs = 0
  private anchor = { x: Infinity, z: Infinity }
  constructor(
    private roads: Roads,
    private crowd: Pedestrians,
  ) {}
  /** Whether somebody rides along. */
  get aboard() {
    return this.active === 'hustle' && !this.passenger
  }
  notice(s: string) {
    this.message = s
    this.markerTime = 3.5
  }
  cancel() {
    this.active = null
    this.objective = this.message = ''
    this.remaining = 0
    this.passenger = this.target = undefined
    this.route = []
    this.stop = -1
  }
  private aim(target: Point, text: string) {
    this.target = { x: target.x, z: target.z }
    this.objective = text
    this.anchor.x = Infinity
  }
  start(job: Job, p: Point & { heading: number }) {
    const cancel = this.active === job
    this.cancel()
    if (cancel) return
    this.active = job
    if (job === 'run') this.aim(circuit[0], 'Reach the start on Galle Road')
    else {
      const at = this.roads.nearest(along(p, p.heading, 38))
      this.aim(at, 'Pick up your passenger')
      this.passenger = this.crowd.waitingSpot(at, p.heading)
    }
  }
  get title() {
    return this.active === 'run' ? 'Galle Road Checkpoint Run' : 'Colombo Tuk-Tuk Hustle'
  }
  update(dt: number, p: Point & { speed: number }, kind: Kind | null) {
    if ((this.markerTime -= dt) <= 0) this.message = ''
    if (!this.target) return
    if (distance(p, this.anchor) > 9) {
      this.route = this.roads.route(p, this.target)
      this.anchor = { x: p.x, z: p.z }
    }
    const near = distance(p, this.target)
    if (this.active === 'run') {
      if (this.stop >= 0 && (this.remaining -= dt) <= 0) {
        this.cancel()
        this.notice('Time up · Start another run')
        return
      }
      if (near > 12 || !kind) return
      if (this.stop === -1) this.remaining = 210
      if (++this.stop === circuit.length - 1) {
        const reward = 1200 + Math.floor(this.remaining) * 5
        this.cash += reward
        this.cancel()
        this.notice('Finish · + LKR ' + reward)
      } else
        this.aim(
          circuit[this.stop + 1],
          (this.stop >= 9 ? 'Marine Drive' : this.stop >= 7 ? 'Station Road' : 'Galle Road') +
            ' · Gate ' +
            (this.stop + 1) +
            ' / ' +
            (circuit.length - 1),
        )
      return
    }
    if (!this.passenger) this.bonus = Math.max(0, this.bonus - dt)
    if (kind !== 'tuktuk') {
      this.objective = 'Get into a tuk-tuk'
      return
    }
    if (this.passenger) {
      this.objective = near < 10 ? 'Stop for your passenger' : 'Pick up your passenger'
      if (near > 10 || Math.abs(p.speed) > 1.8) return
      this.passenger = undefined
      do {
        this.stop = this.runs++ % destinations.length
      } while (distance(destinations[this.stop], p) < 110)
      const goal = this.roads.nearest(destinations[this.stop])
      this.aim(goal, 'Drop off at ' + destinations[this.stop].name)
      this.fare = 120 + Math.round(distance(p, goal) * 0.26)
      this.bonus = distance(p, goal) / 5
    } else {
      this.objective = (near < 12 ? 'Stop at ' : 'Drop off at ') + destinations[this.stop].name
      if (near > 12 || Math.abs(p.speed) > 2) return
      const bonus = Math.min(300, Math.ceil(this.bonus * 2))
      this.cash += this.fare + bonus
      this.cancel()
      this.notice('Fare + LKR ' + this.fare + ' · Speed bonus + ' + bonus)
    }
  }
}
