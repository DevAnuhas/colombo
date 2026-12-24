/** Traffic lights: which stop lines may go, and the poles with heads and countdown boxes that say so. */
import { BufferAttribute, BufferGeometry, CircleGeometry, InstancedBufferAttribute, InstancedMesh, PlaneGeometry, ShaderMaterial, type Scene } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Collision } from '../ride/Collision'
import { Model, modelMaterial, type Finish } from '../world/model'
import { place, Scatter } from '../world/Scatter'
import { TURN, type SceneData } from './scene'

export const RED = 0, AMBER = 1, GREEN = 2
const GO = 14, WALK = 9, FLOW = 22, CLEAR = 2 // seconds: green at a junction, red and green at a crossing, and red for everybody
export const WARN = 3 // amber

/** Timing of every set of lights. Junctions let one axis go at a time; a crossing on its own stops the street for whoever walks. */
export class Lights {
  now = 0
  private readonly phases: number[]

  constructor({ lights }: Pick<SceneData, 'lights'>) {
    this.phases = lights.map(([phases]) => phases)
  }

  /** What a phase of a set shows, and for how many more seconds. */
  show(set: number, phase: number) {
    const alone = this.phases[set] < 2, go = alone ? FLOW : GO, half = alone ? FLOW + WARN + WALK : GO + WARN + CLEAR, cycle = alone ? half : half * 2
    const t = (((this.now + set * 11 - phase * half) % cycle) + cycle) % cycle
    return t < go ? { colour: GREEN, left: go - t } : t < go + WARN ? { colour: AMBER, left: go + WARN - t } : { colour: RED, left: cycle - t }
  }
}

const BLACK: Finish = { color: '#17191a', rough: 0.55 }, POLE: Finish = { color: '#e9e7df', rough: 0.55 }, BAND: Finish = { color: '#1b1c1d', rough: 0.55 }
const HEAD = 3.15, OVER = 5.75, GAP = 0.33 // metres: middle of the head on the pole, height of the one on the arm, and between two lenses
const REACH = [0, 4.6, 6.2]

/** The pole stands at the origin and shows its lights to whoever comes from +z. The arm reaches to the right, over the road. */
function pole(reach: number, near: boolean) {
  const m = new Model(!near), top = reach ? 6.05 : 3.75, r = reach ? 0.095 : 0.06
  m.cylinder(r * 0.85, r, top, [0, top / 2, 0], POLE, undefined, 12)
  for (let y = 0.3; y < 2.3; y += 0.6) m.cylinder(r + 0.004, r + 0.004, 0.3, [0, y, 0], BAND, undefined, 12, true)
  const lens = (x: number, y: number) => { if (near) m.cylinder(0.145, 0.145, 0.16, [x, y + 0.03, 0.3], BLACK, [Math.PI / 2, 0, 0], 16, true) }
  m.box([0.36, 1.06, 0.2], [0, HEAD, 0.14], BLACK).box([0.36, 0.34, 0.2], [0, HEAD + 0.74, 0.14], BLACK)
  for (const k of [-1, 0, 1]) lens(0, HEAD + k * GAP)
  if (reach) {
    m.cylinder(0.05, 0.075, reach + 0.4, [(reach + 0.4) / 2, OVER, 0], POLE, [0, 0, -Math.PI / 2], 10)
    m.box([1.06, 0.36, 0.2], [reach - 0.1, OVER, 0.15], BLACK).box([0.52, 0.36, 0.2], [reach - 0.92, OVER, 0.15], BLACK)
    for (const k of [-1, 0, 1]) lens(reach - 0.1 + k * GAP, OVER)
  }
  if (near) m.box([0.42, 0.06, 0.42], [0, 0.03, 0], BAND).box([0.3, 0.5, 0.2], [0, 1.25, -0.16], { color: '#8f9693', rough: 0.4, metal: 0.4 })
  return m.build()
}

/** Everything that lights up on a pole. `part` is 0 to 2 for the lenses, then seven segments for the tens and seven for the units. */
function lamps(reach: number) {
  const parts: BufferGeometry[] = []
  const add = (g: BufferGeometry, x: number, y: number, z: number, part: number) => {
    g.translate(x, y, z)
    g.setAttribute('part', new BufferAttribute(new Float32Array(g.attributes.position.count).fill(part), 1))
    parts.push(g)
  }
  const digits = (x: number, y: number, z: number) => {
    for (const d of [0, 1]) {
      const cx = x + (d - 0.5) * 0.165
      for (const [k, u, v, w, h] of [[0, 0, 1, 1, 0], [1, 1, 0.5, 0, 1], [2, 1, -0.5, 0, 1], [3, 0, -1, 1, 0], [4, -1, -0.5, 0, 1], [5, -1, 0.5, 0, 1], [6, 0, 0, 1, 0]])
        add(new PlaneGeometry(w ? 0.085 : 0.024, h ? 0.095 : 0.024), cx + u * 0.05, y + v * 0.108, z, 3 + d * 7 + k)
    }
  }
  for (const k of [0, 1, 2]) add(new CircleGeometry(0.125, 18), 0, HEAD + GAP - k * GAP, 0.245, k)
  digits(0, HEAD + 0.74, 0.245)
  if (reach) {
    for (const k of [0, 1, 2]) add(new CircleGeometry(0.125, 18), reach - 0.1 + GAP - k * GAP, OVER, 0.255, k)
    digits(reach - 0.92, OVER, 0.255)
  }
  return mergeGeometries(parts)
}

/** Lamps glow by themselves, day and night, and grow a little with distance so that a driver can still tell them apart. */
const glow = () => new ShaderMaterial({
  vertexShader: /* glsl */ `
    attribute float part;
    attribute vec2 state; // colour, seconds left
    varying vec3 vGlow;
    const int SEGMENTS[10] = int[10](63, 6, 91, 79, 102, 109, 125, 7, 127, 111);
    void main() {
      vec3 hue = state.x < 0.5 ? vec3(1.0, 0.035, 0.02) : state.x < 1.5 ? vec3(1.0, 0.42, 0.01) : vec3(0.02, 0.95, 0.32);
      bool on = part < 2.5 && abs(part - state.x) < 0.5;
      if (part > 2.5 && state.x != 1.0) {
        int k = int(part) - 3, n = int(state.y), digit = k < 7 ? n / 10 : n - n / 10 * 10;
        on = (k > 6 || n > 9) && ((SEGMENTS[digit] >> (k < 7 ? k : k - 7)) & 1) == 1;
      }
      vGlow = on ? hue * 3.2 : part < 2.5 ? vec3(0.018) : vec3(0.004);
      gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec3 vGlow;
    void main() {
      gl_FragColor = vec4(vGlow, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
})

const sign = (entry: boolean) => {
  const m = new Model(), WHITE: Finish = { color: '#f4f3ee', rough: 0.45 }, tilt: [number, number, number] = [Math.PI / 2, 0, 0]
  m.cylinder(0.035, 0.035, 2.9, [0, 1.45, 0], POLE, undefined, 8)
  for (let y = 0.3; y < 2; y += 0.6) m.cylinder(0.038, 0.038, 0.3, [0, y, 0], BAND, undefined, 8, true)
  if (entry) return m.cylinder(0.32, 0.32, 0.025, [0, 2.62, 0.05], WHITE, tilt, 28).cylinder(0.3, 0.3, 0.02, [0, 2.62, 0.058], { color: '#c3161c', rough: 0.4 }, tilt, 28).box([0.44, 0.1, 0.012], [0, 2.62, 0.07], WHITE).build()
  m.box([0.6, 0.6, 0.025], [0, 2.6, 0.05], WHITE).box([0.56, 0.56, 0.02], [0, 2.6, 0.058], { color: '#0f4f9d', rough: 0.4 }).box([0.09, 0.27, 0.012], [0, 2.53, 0.07], WHITE)
  return m.loft([[[-0.14, 2.64, 0.076], [0.14, 2.64, 0.076]], [[0, 2.82, 0.076], [0, 2.82, 0.076]]], WHITE, { closed: false, caps: false }).build()
}

const PAVEMENT = 0.12

/** Poles, their lamps and the one-way signs. Returns what has to be drawn every frame. */
export function buildLights(scene: Scene, { poles, signs }: SceneData, collision: Collision, lights: Lights) {
  const material = modelMaterial(), scatters: Scatter[] = [], posts: number[] = [], shown: { mesh: InstancedMesh; state: InstancedBufferAttribute; of: [number, number][] }[] = []
  const all = Array.from({ length: poles.length / 6 }, (_, i) => poles.slice(i * 6, i * 6 + 6))
  for (const [k, reach] of REACH.entries()) {
    const mine = all.filter((p) => (p[5] ? (p[5] < 55 ? 1 : 2) : 0) === k), at = new Float32Array(mine.length * 16)
    if (!mine.length) continue
    mine.forEach(([x, z, t], i) => {
      place(at, i, x / 10, PAVEMENT, z / 10, t * TURN)
      posts.push(x / 10, z / 10, 0.12)
    })
    scatters.push(new Scatter(scene, at, [{ geometry: pole(reach, true), material, until: 55 }, { geometry: pole(reach, false), material, until: 420 }], 7, 3))
    const geometry = lamps(reach), state = new InstancedBufferAttribute(new Float32Array(mine.length * 2), 2), mesh = new InstancedMesh(geometry, glow(), mine.length)
    geometry.setAttribute('state', state)
    mesh.instanceMatrix.array.set(at)
    mesh.frustumCulled = false
    scene.add(mesh)
    shown.push({ mesh, state, of: mine.map((p) => [p[3], p[4]]) })
  }
  for (const kind of [0, 1]) {
    const mine = Array.from({ length: signs.length / 4 }, (_, i) => signs.slice(i * 4, i * 4 + 4)).filter((s) => s[3] === kind), at = new Float32Array(mine.length * 16)
    mine.forEach(([x, z, t], i) => {
      place(at, i, x / 10, PAVEMENT, z / 10, t * TURN)
      posts.push(x / 10, z / 10, 0.06)
    })
    scatters.push(new Scatter(scene, at, [{ geometry: sign(kind === 1), material, until: 190 }], 2, 1.5))
  }
  collision.addPosts('lights', posts)
  const update = () => {
    for (const { state, of } of shown) {
      of.forEach(([set, phase], i) => { const { colour, left } = lights.show(set, phase); state.setXY(i, colour, Math.ceil(left)) })
      state.needsUpdate = true
    }
  }
  return { scatters, update }
}
