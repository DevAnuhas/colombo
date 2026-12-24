import { Matrix4, Quaternion, Vector3 } from 'three'

export type Body = 'man' | 'woman'
export type Clip = 'idle' | 'talk' | 'fold' | 'phone' | 'walk' | 'stroll' | 'jog' | 'sprint' | 'air' | 'sit' | 'chat' | 'drive'
/** What pipeline/models/motion.mjs wrote: `speed` is how fast the ground passes under a gait, in metres per second. */
export interface Motion {
  bones: string[]
  parents: number[]
  bodies: Record<Body, number[]>
  clips: Record<Clip, { frames: number; seconds: number; speed?: number; data: string }>
}
interface Track { frames: number; seconds: number; speed: number; data: Int16Array }

const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), e = new Vector3(), f = new Vector3(), hinge = new Vector3(), upright = new Vector3()
const outward = { l: new Vector3(-1, 0, 0), r: new Vector3(1, 0, 0) }, down = new Vector3(0, -1, 0)
const q = new Quaternion(), was = new Quaternion(), basis = new Matrix4()

/** The turn that takes a pair of directions at right angles to another such pair. */
function align(from: Vector3, up: Vector3, to: Vector3, upward: Vector3, out: Quaternion) {
  was.setFromRotationMatrix(basis.makeBasis(from, up, d.crossVectors(from, up))).invert()
  return out.setFromRotationMatrix(basis.makeBasis(to, upward, d.crossVectors(to, upward))).multiply(was)
}

/**
 * One body in one pose. Every bone knows how far it has turned from standing with the arms out (`turns`, in the person's own
 * axes: facing -z) and where its joint is (`at`), so poses can be blended first and then bent to reach something.
 */
export class Skeleton {
  readonly index: Record<string, number>
  readonly tracks = {} as Record<Clip, Track>
  private readonly count: number
  private readonly parents: number[]
  private readonly rests: Record<Body, Vector3[]>
  private rest: Vector3[]
  readonly at: Vector3[]
  readonly turns: Quaternion[]
  private readonly sum: Float32Array
  constructor({ bones, parents, bodies, clips }: Motion) {
    this.count = bones.length
    this.parents = parents
    this.index = Object.fromEntries(bones.map((name, i) => [name, i]))
    const joints = (list: number[]) => bones.map((_, i) => new Vector3(...list.slice(i * 3, i * 3 + 3)))
    this.rests = { man: joints(bodies.man), woman: joints(bodies.woman) }
    this.rest = this.rests.man
    this.at = bones.map(() => new Vector3())
    this.turns = bones.map(() => new Quaternion())
    this.sum = new Float32Array(3 + bones.length * 4)
    for (const [name, { frames, seconds, speed = 0, data }] of Object.entries(clips)) {
      const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
      this.tracks[name as Clip] = { frames, seconds, speed, data: new Int16Array(bytes.buffer) }
    }
  }

  begin(body: Body) {
    this.rest = this.rests[body]
    this.sum.fill(0)
  }

  /** Mix in a clip at `time`, counted in rounds of it. The weights of one pose should add up to 1. */
  add(clip: Clip, time: number, weight: number) {
    if (weight < 0.002) return
    const { frames, data } = this.tracks[clip], { sum } = this, size = sum.length
    const t = (time - Math.floor(time)) * frames, f = Math.min(Math.floor(t), frames - 1), k = t - f
    const from = f * size, to = ((f + 1) % frames) * size
    for (let i = 0; i < 3; i++) sum[i] += ((data[from + i] * (1 - k) + data[to + i] * k) / 1e4) * weight
    for (let i = 3; i < size; i += 4) {
      const p = from + i, n = to + i
      const near = data[p] * data[n] + data[p + 1] * data[n + 1] + data[p + 2] * data[n + 2] + data[p + 3] * data[n + 3] < 0 ? -k : k
      const x = data[p] * (1 - k) + data[n] * near, y = data[p + 1] * (1 - k) + data[n + 1] * near
      const z = data[p + 2] * (1 - k) + data[n + 2] * near, w = data[p + 3] * (1 - k) + data[n + 3] * near
      const share = ((sum[i] * x + sum[i + 1] * y + sum[i + 2] * z + sum[i + 3] * w < 0 ? -1 : 1) * weight) / 32767
      sum[i] += x * share
      sum[i + 1] += y * share
      sum[i + 2] += z * share
      sum[i + 3] += w * share
    }
  }

  /** Turn the mix into a pose. With `seat` the hips go there instead of where the clips have them. */
  settle(seat?: Vector3) {
    const { sum, turns, at, rest } = this
    for (let i = 0; i < this.count; i++) turns[i].fromArray(sum, 3 + i * 4).normalize()
    if (seat) at[0].copy(seat)
    else at[0].fromArray(sum).multiplyScalar(rest[0].y / this.rests.man[0].y).add(rest[0])
    this.follow(1)
  }

  /** Put the joints from bone `first` on back where their parents take them. */
  follow(first: number, last = this.count) {
    for (let i = first; i < last; i++) {
      const p = this.parents[i]
      this.at[i].subVectors(this.rest[i], this.rest[p]).applyQuaternion(this.turns[p]).add(this.at[p])
    }
  }

  /** Bend the back forward by `pitch` and sideways by `yaw`, all of it at the chest and only some of it at the hips and the head. */
  bow(pitch: number, yaw = 0) {
    const { index, turns } = this
    const by = (bone: string, share: number, turn = share) => turns[index[bone]].premultiply(q.setFromAxisAngle(a.set(-1, 0, 0), pitch * share)).premultiply(q.setFromAxisAngle(a.set(0, -1, 0), yaw * turn))
    by('pelvis', 0.3, 0)
    by('spine_01', 0.6, 0.2)
    by('spine_02', 0.85, 0.35)
    for (const bone of ['spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r']) by(bone, 1, 0.5)
    by('neck_01', 0.6, 0.8)
    by('Head', 0.15, 1)
    this.follow(1)
  }

  /** How far a limb is from being able to touch `target`: over 1 it cannot. */
  stretch(limb: 'arm' | 'leg', side: 'l' | 'r', target: Vector3) {
    const [upper, lower, end] = this.limb(limb, side), { rest, at } = this
    return at[upper].distanceTo(target) / (rest[lower].distanceTo(rest[upper]) + rest[end].distanceTo(rest[lower]))
  }
  private limb(limb: 'arm' | 'leg', side: 'l' | 'r') {
    const { index } = this
    return limb === 'arm' ? [index[`upperarm_${side}`], index[`lowerarm_${side}`], index[`hand_${side}`]] : [index[`thigh_${side}`], index[`calf_${side}`], index[`foot_${side}`]]
  }

  /** Bring the wrist or the ankle to `target`, with the elbow or the knee pointing towards `pole`. */
  reach(limb: 'arm' | 'leg', side: 'l' | 'r', target: Vector3, pole: Vector3) {
    const [upper, lower, end] = this.limb(limb, side), { rest, at, turns } = this
    const long = rest[lower].distanceTo(rest[upper]), short = rest[end].distanceTo(rest[lower])
    const way = a.subVectors(target, at[upper]), far = Math.min(Math.max(way.length(), Math.abs(long - short) + 0.02), (long + short) * 0.995)
    way.normalize()
    const cos = (long * long + far * far - short * short) / (2 * long * far)
    const aside = b.copy(pole).addScaledVector(way, -pole.dot(way)).normalize()
    at[end].copy(at[upper]).addScaledVector(way, far)
    at[lower].copy(at[upper]).addScaledVector(way, long * cos).addScaledVector(aside, long * Math.sqrt(Math.max(0, 1 - cos * cos)))
    // The joint is a hinge. With the arms out it stands upright, in the legs it runs from right to left.
    hinge.crossVectors(c.subVectors(at[lower], at[upper]), d.subVectors(at[end], at[lower])).normalize()
    for (const [bone, next] of [[upper, lower], [lower, end]]) {
      const to = b.subVectors(at[next], at[bone]).normalize(), from = c.subVectors(rest[next], rest[bone]).normalize()
      if (limb === 'arm') upright.set(0, side === 'r' ? 1 : -1, 0)
      else upright.set(-1, 0, 0)
      upright.addScaledVector(from, -upright.dot(from)).normalize()
      align(from, upright, to, hinge, turns[bone])
    }
    if (limb === 'leg') this.follow(end + 1, end + 2)
  }

  /** Hold what lies in the right hand to the ear. */
  listen() {
    const { index, at, turns } = this, hand = index.hand_r, head = index.Head, elbow = index.lowerarm_r
    e.set(0.092, 0.075, 0.0).applyQuaternion(turns[head]).add(at[head])
    f.set(0.085, -0.045, -0.012).applyQuaternion(turns[hand]).add(at[hand])
    e.sub(f).add(at[hand])
    f.copy(at[elbow]).sub(at[index.upperarm_r])
    this.reach('arm', 'r', e, f)
  }

  /** Turn a hand so that its fingers point along `fingers` and its palm faces `palm`, which should be at right angles. */
  grasp(side: 'l' | 'r', fingers: Vector3, palm: Vector3) {
    align(outward[side], down, fingers, palm, this.turns[this.index[`hand_${side}`]])
  }

  /** Where something goes that lies at `x, y, z` with the arms out and moves along with a bone. */
  carried(bone: string, x: number, y: number, z: number, out: Matrix4) {
    const i = this.index[bone]
    return out.compose(a.set(x, y, z).applyQuaternion(this.turns[i]).add(this.at[i]), this.turns[i], b.set(1, 1, 1))
  }

  /** Three rows of a matrix for every bone, as the shader wants them. */
  write(into: Float32Array, offset: number) {
    for (let i = 0; i < this.count; i++, offset += 12) {
      const { x, y, z, w } = this.turns[i], r = this.rest[i], p = this.at[i]
      const xx = 1 - 2 * (y * y + z * z), xy = 2 * (x * y - z * w), xz = 2 * (x * z + y * w)
      const yx = 2 * (x * y + z * w), yy = 1 - 2 * (x * x + z * z), yz = 2 * (y * z - x * w)
      const zx = 2 * (x * z - y * w), zy = 2 * (y * z + x * w), zz = 1 - 2 * (x * x + y * y)
      into[offset] = xx
      into[offset + 1] = xy
      into[offset + 2] = xz
      into[offset + 3] = p.x - xx * r.x - xy * r.y - xz * r.z
      into[offset + 4] = yx
      into[offset + 5] = yy
      into[offset + 6] = yz
      into[offset + 7] = p.y - yx * r.x - yy * r.y - yz * r.z
      into[offset + 8] = zx
      into[offset + 9] = zy
      into[offset + 10] = zz
      into[offset + 11] = p.z - zx * r.x - zy * r.y - zz * r.z
    }
  }
}
