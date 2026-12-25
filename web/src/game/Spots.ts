/** Places that are always there: cash machines, ammunition, and where one wakes up after things went wrong. */
import type { Markers } from '../render/Markers'
import type { Collision } from '../ride/Collision'
import type { Folk } from './Folk'
import type { Blip } from './Jobs'
import { along, bearing, distance, type Point, type Roads } from './Roads'

export const ROUNDS = 24, PRICE = 600
const tills: Point[] = [{ x: 98, z: 470 }, { x: -190, z: -560 }, { x: 655, z: -1010 }, { x: 640, z: 470 }, { x: 1500, z: 60 }, { x: 400, z: 1190 }, { x: 1090, z: 1000 }]
const counters: Point[] = [{ x: 860, z: -1120 }, { x: 760, z: 600 }]
export const hospital: Point = { x: 1006, z: 829 }, station: Point = { x: -110, z: -873 }
type Spot = Point & { kind: 'atm' | 'ammo'; heading: number; ready: boolean }

export class Spots {
  readonly list: Spot[]
  constructor(private roads: Roads, private folk: Folk, private collision: Collision, private markers: Markers) {
    const put = (kind: Spot['kind']) => (p: Point): Spot => ({ ...roads.kerb(p), kind, ready: false })
    this.list = [...tills.map(put('atm')), ...counters.map(put('ammo'))]
  }
  /** The pavement is only known where the map has loaded. */
  settle(player: Point) {
    let changed = false
    for (const spot of this.list) {
      if (spot.ready || distance(spot, player) > 260) continue
      for (let i = 0; i < 14 && !spot.ready; i++) {
        const road = this.roads.kerb(along(spot, spot.heading, (i % 2 ? -4 : 4) * Math.ceil(i / 2))), at = this.folk.waitingSpot(road, road.heading)
        if (at === road || this.collision.circle(at.x, at.z, 0.7)) continue
        Object.assign(spot, { x: at.x, z: at.z, heading: bearing(at, road), ready: true })
      }
      if (!spot.ready) continue
      if (spot.kind === 'atm') this.collision.addPosts('tills', [spot.x, spot.z, 0.42])
      changed = true
    }
    if (changed) this.markers.machines(this.list.filter((s) => s.ready && s.kind === 'atm'))
  }
  /** Within arm's reach. */
  at(p: Point) { return this.list.find((s) => s.ready && distance(s, p) < (s.kind === 'atm' ? 1.5 : 1.2)) }
  get blips(): Blip[] {
    return [
      ...this.list.map(({ x, z, kind }) => ({ x, z, icon: kind, label: kind === 'atm' ? 'Cash machine' : 'Ammunition' })),
      { ...hospital, icon: 'hospital', label: 'Hospital' }, { ...station, icon: 'station', label: 'Police station' },
    ]
  }
}
