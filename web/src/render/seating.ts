import { Quaternion, Vector3 } from 'three'
import type { Kind } from '../game/Handling'
import type { Clip, Skeleton } from './Skeleton'

type Spot = [number, number, number]
interface Place {
  clip: Clip
  /** Metres from the seat's mark to where this body sits: to the right, up and back. */
  at?: Spot
  /** How far the back bends forward, in radians. */
  lean: number
  /** The right ankle, from the seat's mark. The left one mirrors it. */
  foot: Spot
  /** Toes down, and knees apart. */
  tip?: number
  knees?: number
  /** The right grip of handlebars, from the pivot, or the size of a wheel, how high it is above the pivot and where one holds it. */
  bars?: Spot
  wheel?: { r: number; up: number; at: number }
  /** Where the hands rest otherwise. */
  lap?: Spot
}
/** The steering of a vehicle: where it turns, seen from the seat, and how far it has. */
export interface Helm { pivot: Vector3; axis: Vector3; angle: number }

export const driving: Record<Kind, Place> = {
  tuktuk: { clip: 'drive', at: [0, -0.1, 0.05], lean: 0.32, foot: [0.2, -0.37, -0.36], knees: 0.35, bars: [0.34, 0.385, 0.147] },
  scooter: { clip: 'drive', lean: 0.08, foot: [0.11, -0.42, -0.36], knees: 0.25, bars: [0.27, 0.34, 0.148] },
  police: { clip: 'drive', lean: 0.2, foot: [0.17, -0.4, -0.1], knees: 0.3, tip: 0.1, bars: [0.27, 0.185, 0.105] },
  hatch: { clip: 'drive', at: [0, -0.06, 0.05], lean: -0.36, foot: [0.13, -0.2, -0.74], tip: -0.5, knees: 0.2, wheel: { r: 0.165, up: 0, at: 1.25 } },
  sedan: { clip: 'drive', at: [0, -0.04, 0.05], lean: -0.27, foot: [0.13, -0.2, -0.74], tip: -0.5, knees: 0.2, wheel: { r: 0.152, up: 0, at: 1.25 } },
  van: { clip: 'drive', at: [0, 0, 0.03], lean: -0.06, foot: [0.14, -0.3, -0.46], tip: -0.2, knees: 0.3, wheel: { r: 0.25, up: 0.146, at: 1.5 } },
  'ctb-bus': { clip: 'drive', at: [0, 0, 0.03], lean: 0.02, foot: [0.16, -0.34, -0.42], tip: -0.15, knees: 0.35, wheel: { r: 0.245, up: 0, at: 1.45 } },
}
export const riding: Record<Kind, Place> = {
  tuktuk: { clip: 'sit', at: [0, -0.04, 0.06], lean: -0.1, foot: [0.12, -0.36, -0.42], lap: [0.12, 0.13, -0.32] },
  scooter: { clip: 'sit', lean: 0.1, foot: [0.2, -0.42, -0.12], knees: 0.5, lap: [0.14, 0.13, -0.24] },
  police: { clip: 'sit', lean: 0.1, foot: [0.2, -0.38, -0.12], knees: 0.5, lap: [0.14, 0.13, -0.24] },
  hatch: { clip: 'sit', at: [0, -0.06, 0.05], lean: -0.36, foot: [0.12, -0.24, -0.7], tip: -0.35, lap: [0.12, 0.13, -0.3] },
  sedan: { clip: 'sit', at: [0, -0.04, 0.05], lean: -0.28, foot: [0.12, -0.24, -0.7], tip: -0.35, lap: [0.12, 0.13, -0.3] },
  van: { clip: 'sit', at: [0, 0, 0.03], lean: -0.08, foot: [0.12, -0.32, -0.42], lap: [0.12, 0.13, -0.3] },
  'ctb-bus': { clip: 'sit', at: [0, 0, 0.02], lean: -0.06, foot: [0.12, -0.4, -0.36], lap: [0.12, 0.13, -0.3] },
}

const HIPS = 0.095 // from the seat to the joint of the hips
const hip = new Vector3(), to = new Vector3(), pole = new Vector3(), grip = new Vector3(), fingers = new Vector3(), palm = new Vector3(), out = new Vector3(), up = new Vector3()
const spin = new Quaternion(), pitch = new Quaternion(), sideways = new Vector3(-1, 0, 0)

/** Sit a body down that has its clips mixed in already. Everything is measured in its own metres, `scale` of which make a real one. */
export function sit(body: Skeleton, place: Place, scale: number, aside: number, glance: number, helm?: Helm) {
  const [x, y, z] = place.at ?? [0, 0, 0]
  body.settle(hip.set((x + aside) / scale, y / scale + HIPS, z / scale))
  let lean = place.lean
  const sides = ['r', 'l'] as const
  const wheel = place.wheel, bars = place.bars
  /** Where a hand goes, and how it lies there. */
  const hold = (side: 'l' | 'r') => {
    const sign = side === 'r' ? 1 : -1
    if (helm && bars) {
      spin.setFromAxisAngle(helm.axis, helm.angle)
      grip.set(bars[0] * sign, bars[1], bars[2]).applyQuaternion(spin).add(helm.pivot)
      fingers.set(0, -0.3, -0.954).applyQuaternion(spin)
      palm.set(0, -0.954, 0.3).applyQuaternion(spin)
      pole.set(sign * 0.75, -0.6, 0.35)
    } else if (helm && wheel) {
      up.set(0, 0, -1).addScaledVector(helm.axis, helm.axis.z).normalize() // the top of the wheel
      out.set(1, 0, 0)
      const angle = wheel.at * sign + helm.angle
      fingers.copy(helm.axis).negate()
      palm.copy(up).multiplyScalar(-Math.cos(angle)).addScaledVector(out, -Math.sin(angle))
      grip.copy(helm.pivot).addScaledVector(helm.axis, wheel.up).addScaledVector(palm, -wheel.r)
      // Not quite straight on, or the wrists would break.
      fingers.addScaledVector(palm, 0.45).normalize()
      palm.addScaledVector(fingers, -palm.dot(fingers)).normalize()
      pole.set(sign * 0.6, -0.8, 0.2)
    } else {
      const [a, b, c] = place.lap ?? [0.12, 0.14, -0.3]
      grip.set(sign * a + aside + x, b, c)
      fingers.set(-sign * 0.35, -0.25, -0.9).normalize()
      palm.set(0, -1, 0).addScaledVector(fingers, fingers.y).normalize()
      pole.set(sign * 0.8, -0.5, 0.4)
    }
    to.copy(grip).divideScalar(scale).addScaledVector(fingers, -0.085).addScaledVector(palm, -0.03)
  }
  body.bow(lean, glance)
  if (helm) for (let i = 0; i < 8; i++) { // lean on until both hands can hold on
    let far = 0
    for (const side of sides) { hold(side); far = Math.max(far, body.stretch('arm', side, to)) }
    if (far < 0.96) break
    body.bow(0.05)
    lean += 0.05
  }
  for (const side of sides) {
    hold(side)
    body.reach('arm', side, to, pole)
    body.grasp(side, fingers, palm)
  }
  const [fx, fy, fz] = place.foot
  for (const side of sides) {
    const sign = side === 'r' ? 1 : -1
    to.set(sign * fx + aside + x, fy, fz).divideScalar(scale)
    body.turns[body.index[`foot_${side}`]].copy(pitch.setFromAxisAngle(sideways, place.tip ?? 0))
    body.turns[body.index[`ball_${side}`]].copy(pitch)
    body.reach('leg', side, to, pole.set(sign * (place.knees ?? 0.15), 0.75, -0.65))
  }
}
