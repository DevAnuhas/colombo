/** What people do with their bodies on top of standing and walking: aim, punch, duck, put their hands up and fall over. */
import { BoxGeometry, BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import type { Skeleton } from './Skeleton'

export interface Act {
  /** How far over they have fallen, 1 is flat on the ground, and whether on their back. */
  fall?: number
  back?: boolean
  /** Pointing a pistol: up or down, and how far to the right of where the feet point. */
  aim?: { pitch: number; twist: number; /** 1 right after a shot. */ kick: number }
  gun?: boolean
  bag?: boolean
  /** Swinging a fist, from 0 to 1. Negative with the left. */
  punch?: number
  guard?: boolean
  hands?: 'up' | 'head' | 'wave'
  phone?: boolean
  /** Sitting on the heels. */
  duck?: number
}

const to = new Vector3(), pole = new Vector3(), dir = new Vector3(), palm = new Vector3(), side = new Vector3(), hip = new Vector3(), feet = [new Vector3(), new Vector3()]
const tilt = new Matrix4()
const ease = (t: number) => t * t * (3 - 2 * t)

/** Three boxes: the slide, the grip and the guard. The barrel points along +x and the sights along -z, as a hand holds it with the arms out. */
export function pistol() {
  const parts = [new BoxGeometry(0.2, 0.027, 0.036).translate(0.075, 0, -0.045), new BoxGeometry(0.044, 0.026, 0.115).rotateY(-0.2).translate(0, 0, 0.025), new BoxGeometry(0.055, 0.01, 0.03).translate(0.05, 0, -0.012)]
  const position: number[] = [], normal: number[] = [], index: number[] = []
  for (const part of parts) {
    const base = position.length / 3
    position.push(...part.attributes.position.array)
    normal.push(...part.attributes.normal.array)
    index.push(...Array.from(part.index!.array, (i) => i + base))
  }
  const all = new BufferGeometry()
  all.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  all.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  return all.setIndex(index)
}

const shoulder = (body: Skeleton, s: 'l' | 'r') => body.at[body.index[`upperarm_${s}`]]

/** Bend a settled body into the act, and move `place`, where it stands, along with it. */
export function act(body: Skeleton, { fall = 0, back = false, aim, punch, guard, hands, duck = 0 }: Act, place: Matrix4) {
  if (duck > 0) {
    // Keep the feet where they are and lower the hips.
    const ankles = (['l', 'r'] as const).map((s, i) => feet[i].copy(body.at[body.index[`foot_${s}`]]))
    body.settle(hip.copy(body.at[0]).add(to.set(0, -0.42 * duck, 0.14 * duck)))
    for (const [i, s] of (['l', 'r'] as const).entries()) body.reach('leg', s, ankles[i], pole.set(s === 'r' ? 0.35 : -0.35, 0.2, -1))
    body.bow(0.75 * duck)
  }
  if (aim) {
    const { pitch, twist, kick } = aim
    if (Math.abs(twist) > 0.01) body.bow(0, twist * 0.8)
    dir.set(Math.sin(twist) * Math.cos(pitch), Math.sin(pitch), -Math.cos(twist) * Math.cos(pitch))
    side.set(Math.cos(twist), 0, Math.sin(twist))
    const r = shoulder(body, 'r')
    to.copy(r).addScaledVector(dir, 0.5 - kick * 0.05).addScaledVector(side, -0.13)
    to.y += 0.06 + kick * 0.03
    dir.y += kick * 0.22
    dir.normalize()
    palm.copy(side).negate().addScaledVector(dir, side.dot(dir)).normalize()
    body.reach('arm', 'r', to, pole.copy(side).multiplyScalar(0.7).add(hip.set(0, -1, 0)))
    body.grasp('r', dir, palm)
    if (Math.abs(twist) < 1.2) {
      to.addScaledVector(side, -0.035).addScaledVector(dir, 0.01)
      to.y -= 0.045
      body.reach('arm', 'l', to, pole.copy(side).multiplyScalar(-0.7).add(hip.set(0, -1, 0)))
      body.grasp('l', dir, palm.negate())
    }
  } else if (punch || guard) {
    for (const s of ['l', 'r'] as const) {
      const sign = s === 'r' ? 1 : -1, swing = punch && Math.sign(punch) === sign ? Math.sin(Math.min(1, Math.abs(punch)) * Math.PI) : 0
      if (swing) body.bow(0.1 * swing, -sign * 0.5 * swing)
      const from = shoulder(body, s)
      to.set(from.x * (0.75 - 0.75 * swing), from.y - 0.1 + swing * 0.1, from.z - 0.27 - swing * 0.32)
      body.reach('arm', s, to, pole.set(sign * 0.8, -0.8, 0.2))
      dir.set(-sign * 0.25 * (1 - swing), 0.35 * (1 - swing), -1).normalize()
      palm.set(-sign, 0, 0).addScaledVector(dir, sign * dir.x).normalize()
      body.grasp(s, dir, palm)
    }
  } else if (hands) for (const s of ['l', 'r'] as const) {
    if (hands === 'wave' && s === 'l') continue
    const sign = s === 'r' ? 1 : -1, from = shoulder(body, s), head = body.at[body.index.Head]
    if (hands === 'head') to.set(head.x + sign * 0.13, head.y + 0.13, head.z + 0.02)
    else to.set(from.x + sign * 0.16, from.y + 0.36, from.z - 0.12)
    body.reach('arm', s, to, pole.set(sign, hands === 'head' ? 0.3 : -0.3, -0.35))
    dir.set(hands === 'head' ? -sign * 0.8 : 0, 1, 0).normalize()
    palm.set(0, 0, -1)
    body.grasp(s, dir, palm)
  }
  if (fall > 0) {
    const k = ease(Math.min(1, fall))
    if (!aim) for (const s of ['l', 'r'] as const) {
      const sign = s === 'r' ? 1 : -1, from = shoulder(body, s)
      to.set(from.x + sign * (0.12 + 0.24 * k), from.y - 0.42 + (s === 'r' ? 0.3 : 0.05) * k, from.z + (back ? 0.02 : -0.05))
      body.reach('arm', s, to, pole.set(sign, 0, back ? 0.2 : -0.2))
    }
    to.copy(body.at[body.index.foot_r]).add(hip.set(0.12 * k, 0.24 * k, -0.08 * k))
    body.reach('leg', 'r', to, pole.set(0.8, 0, -1))
    place.multiply(tilt.makeTranslation(0, 0.12 * k, 0)).multiply(tilt.makeRotationX((back ? 1 : -1) * k * Math.PI * 0.5))
  }
}
