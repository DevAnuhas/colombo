/** The four shots of the trailer: where the camera, the tuk-tuk and the extras go. Metres and seconds throughout. */
import { CatmullRomCurve3, MathUtils, Vector3 } from 'three'
import { handling, type Driver, type Kind } from '../game/Handling'
import { along, angle, bearing } from '../game/Roads'

/** Every shot starts this long before its first frame: traffic is under way and the camera already moving at the cut. */
export const LEAD = 1.5

type P2 = [x: number, z: number]
type P3 = [x: number, y: number, z: number]
export interface Extra {
  kind: Kind
  color: string
  pose: (t: number) => Driver
}
export interface Shot {
  seconds: number
  /** Vertical field of view at the first and the last frame. */
  fov: [number, number]
  eye: CatmullRomCurve3
  gaze: CatmullRomCurve3
  /** The tuk-tuk. Traffic and people live around it, so it is somewhere in every shot, seen or not. */
  ride: Extra['pose']
  extras: Extra[]
  /** How far away things still cast shadows. */
  shadows: number
  /** Picks the traffic and the people. Chosen so that nobody gets in the way of the scripted vehicles. */
  seed: number
}

/** Evenly spaced in time from the lead-in to the last frame. */
const keys = (points: P3[]) => new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom')

/** Drive a smooth line at a steady speed, steering through its bends. */
function drive(points: P2[], speed: number, base = handling.tuktuk.base): Extra['pose'] {
  const line = new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal')
  line.arcLengthDivisions = 2000
  const length = line.getLength(),
    p = new Vector3(),
    way = new Vector3()
  const course = (d: number) => {
    line.getTangentAt(MathUtils.clamp(d / length, 0, 1), way)
    return Math.atan2(way.x, -way.z)
  }
  return (t) => {
    const d = (t + LEAD) * speed
    line.getPointAt(MathUtils.clamp(d / length, 0, 1), p)
    return { x: p.x, z: p.z, heading: course(d), speed, steer: Math.atan(base * angle(course(d + 0.5), course(d - 0.5))), braking: false }
  }
}
const parked = (at: P2, heading: number): Extra['pose'] => () => ({ x: at[0], z: at[1], heading, speed: 0, steer: 0, braking: false })

// --- Pettah ----------------------------------------------------------------------------------------------------------
// 2nd Cross Street runs one way north past the Red Mosque and crosses Main Street, which runs one way west.

const crossing = { x: 744, z: -1208.2 }
const south = bearing({ x: 766.5, z: -1127.8 }, crossing),
  north = bearing(crossing, { x: 724.3, z: -1285.3 })
/** Metres past the crossing and to the right of the middle of 2nd Cross Street. */
const street = (d: number, side: number): P2 => {
  const { x, z } = along(crossing, d < 0 ? south : north, d, side)
  return [x, z]
}
const PACE = 17,
  START = -33 // where the tuk-tuk is at the first frame
const tuk = drive(
  [street(START - LEAD * PACE, 0), street(-46, 0.3), street(-34, 1), street(-26, 1.1), street(-17, 0), street(-9, -1.1), street(-1, -0.7), street(9, -0.2), street(16, -0.7), street(24, -1.1), street(34, -0.5), street(50, 0), street(70, 0)],
  PACE,
)
/** Somebody slower in the same direction, level with the tuk-tuk at `when`. */
const overtaken = (when: number, side: number, speed: number) => {
  const from = START + when * PACE - speed * (when + LEAD)
  return drive([street(from, side), street(from + 60, side)], speed)
}
/** The bus is halfway across the junction at `when`. */
const crossed = (when: number, speed: number) => {
  const west = bearing({ x: 802.4, z: -1236.7 }, crossing),
    { x, z } = along(crossing, west, -speed * (when + LEAD))
  return drive([[x, z], [crossing.x, crossing.z], [734.2, -1203.3], [633.5, -1155.9]], speed, handling['ctb-bus'].base)
}
/**
 * The chase, then from the crossing on a swing out over the open lot until the tuk-tuk passes in front of the mosque.
 * Both views are [metres ahead of the tuk-tuk, right of the middle of the street, height]. The camera starts out on the
 * very line the tuk-tuk took, so it fits through every gap that it did.
 */
const chase = (from: P3, to: P3, onLine: boolean) =>
  keys(
    Array.from({ length: 14 }, (_, i): P3 => {
      const t = i / 2 - LEAD,
        swing = MathUtils.smoothstep(t, 2.3, 4.8) // not before the one-way sign on the left is behind
      const [ahead, side, y] = from.map((v, k) => MathUtils.lerp(v, to[k], swing))
      const [x, z] = street(START + t * PACE + ahead, side),
        line = tuk(t + ahead / PACE),
        [mx, mz] = street(START + t * PACE + ahead, 0),
        follow = onLine ? 1 - swing : 0
      return [x + (line.x - mx) * follow, y, z + (line.z - mz) * follow]
    }),
  )

export const shots: Shot[] = [
  // Low over Beira Lake, up along the Lotus Tower to its flower, and on towards the Fort skyline.
  {
    seconds: 3.5,
    fov: [66, 60],
    eye: keys([[1536, 1.7, 445], [1498, 1.7, 345], [1500, 24, 272], [1556, 98, 215], [1568, 178, 162], [1498, 228, 108]]),
    gaze: keys([[1471, 118, -3], [1471, 118, -3], [1462, 142, -20], [1355, 196, -115], [1232, 196, -138], [1213, 184, -153]]),
    ride: parked([1500, -110], 0),
    extras: [],
    shadows: 900,
    seed: 4,
  },
  {
    seconds: 5,
    fov: [62, 58],
    eye: chase([-6.2, 0, 2.1], [-2, -14, 3.2], true),
    gaze: chase([7, 0, 1.5], [9, 17, 11], false),
    ride: tuk,
    extras: [
      { kind: 'sedan', color: '#e9ebea', pose: overtaken(0.35, -1.55, 5) },
      { kind: 'van', color: '#eeeeea', pose: overtaken(1.45, 1.5, 4) },
      { kind: 'ctb-bus', color: '#ffffff', pose: crossed(0.95, 9) },
      { kind: 'sedan', color: '#23406b', pose: parked(street(24, 1.6), north) },
    ],
    shadows: 310,
    seed: 21,
  },
  // Along the surf from Marine Drive to Galle Face Green, One Galle Face and the World Trade Center ahead.
  {
    seconds: 4,
    fov: [62, 58],
    eye: keys([[112, 4.5, 1065], [86, 4.5, 970], [55, 5.5, 868], [21, 8, 762], [-20, 13, 645], [-64, 21, 525]]),
    gaze: keys([[52, 44, 600], [38, 50, 500], [18, 60, 350], [-2, 74, 170], [-18, 90, 40], [-28, 104, -50]]),
    ride: parked([40, 400], north),
    extras: [],
    shadows: 700,
    seed: 4,
  },
  // Back across the lake, past the Lotus Tower and up, facing the sun, until the whole map is in the picture.
  {
    seconds: 3.5,
    fov: [56, 50],
    eye: keys([[1180, 150, -235], [1262, 170, -225], [1500, 232, -140], [1850, 430, -330], [2230, 690, -680], [2410, 815, -830]]),
    gaze: keys([[0, 60, -50], [0, 60, -50], [230, 50, -40], [470, 25, -20], [600, 0, -30], [620, 0, -40]]),
    ride: parked([1010, -468], 0),
    extras: [],
    shadows: 3000,
    seed: 4,
  },
]
