/** Lamp posts, bus halts, bollards and the granite boulders of the sea wall. */
import { Color, IcosahedronGeometry, Vector3, type Scene } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Collision } from '../ride/Collision'
import { Model, modelMaterial, type Finish } from '../world/model'
import { random } from '../world/plants'
import { place, Scatter } from '../world/Scatter'
import { TURN, type SceneData } from './scene'

const PAVEMENT = 0.12
const GALVANISED: Finish = { color: '#7d8586', rough: 0.42, metal: 0.65 }, DARK: Finish = { color: '#24282a', rough: 0.5, metal: 0.3 }

function lamp(near: boolean) {
  const m = new Model(), sides = near ? 10 : 5
  m.cylinder(0.055, 0.105, 7.6, [0, 3.8, 0], GALVANISED, undefined, sides)
  m.tube([[0, 7.5, 0], [0, 8.35, -0.12], [0, 8.75, -0.75], [0, 8.86, -1.9]], 0.045, GALVANISED, near ? 7 : 4, near ? 14 : 5)
  m.box([0.24, 0.09, 0.72], [0, 8.86, -2.2], DARK, [0.05, 0, 0]).box([0.18, 0.02, 0.5], [0, 8.81, -2.22], { color: '#fff1cf', rough: 0.3, glow: 1 }, [0.05, 0, 0])
  if (near) m.cylinder(0.15, 0.17, 0.42, [0, 0.21, 0], DARK).box([0.34, 0.03, 0.34], [0, 0.015, 0], DARK).box([0.02, 0.36, 0.13], [0, 0.95, 0.1], DARK).cylinder(0.075, 0.075, 0.05, [0, 7.55, 0], DARK)
  return m.build()
}

const SIGN_BLUE: Finish = { color: '#10509a', rough: 0.4 }, WHITE: Finish = { color: '#f2f2ee', rough: 0.45 }

/** Pole with the blue bus plate; the bus on it is built from slabs, so no texture is needed. */
function halt(m: Model, x: number, z: number) {
  m.cylinder(0.035, 0.04, 2.75, [x, 1.375, z], GALVANISED)
  m.box([0.58, 0.78, 0.03], [x, 2.62, z - 0.045], SIGN_BLUE).box([0.44, 0.44, 0.012], [x, 2.7, z - 0.064], WHITE)
  m.box([0.3, 0.27, 0.01], [x, 2.72, z - 0.073], { color: '#151a20', rough: 0.4 }).box([0.25, 0.11, 0.008], [x, 2.765, z - 0.08], WHITE)
  for (const s of [-1, 1]) m.box([0.05, 0.05, 0.01], [x + s * 0.095, 2.57, z - 0.073], { color: '#151a20', rough: 0.4 }).box([0.045, 0.03, 0.008], [x + s * 0.1, 2.635, z - 0.08], { color: '#ffdf7a', rough: 0.4 })
  m.box([0.44, 0.07, 0.012], [x, 2.38, z - 0.064], WHITE)
}

function shelter() {
  const m = new Model(), STEEL: Finish = { color: '#d9dcda', rough: 0.35, metal: 0.4 }
  m.box([4.5, 0.08, 1.5], [0, 0.04, 0], { color: '#a9a498', rough: 0.9 })
  for (const x of [-2.05, 0, 2.05]) {
    m.box([0.09, 2.45, 0.09], [x, 1.25, 0.6], STEEL)
    m.tube([[x, 2.35, 0.6], [x, 2.62, 0.25], [x, 2.68, -0.9]], 0.04, STEEL, 6, 10)
  }
  // Curved roof in the blue the municipal council likes, with a white fascia.
  const roof = Array.from({ length: 9 }, (_, i) => { const t = i / 8, z = 0.82 - t * 1.86, y = 2.56 + Math.sin(t * Math.PI * 0.72) * 0.24; return [z, y] })
  m.loft(roof.map(([z, y]) => [[2.35, y, z], [-2.35, y, z]] as [number, number, number][]).reverse(), { color: '#1c63ae', rough: 0.35, metal: 0.2 }, { closed: false, caps: false })
  m.loft(roof.map(([z, y]) => [[2.35, y - 0.03, z], [-2.35, y - 0.03, z]] as [number, number, number][]), { color: '#dfe6e8', rough: 0.6 }, { closed: false, caps: false })
  m.box([4.72, 0.16, 0.04], [0, 2.71, -1.05], WHITE).box([3.4, 0.09, 0.012], [0, 2.71, -1.076], SIGN_BLUE)
  m.box([1.96, 1.35, 0.02], [-1.02, 1.42, 0.6], { color: '#8fb0ac', rough: 0.06, metal: 0.55 })
  // Advertising panel: tea country at dusk, in bands.
  m.box([1.9, 1.5, 0.07], [1.02, 1.4, 0.6], DARK)
  for (const [y, h, c] of [[1.92, 0.36, '#f3a24a'], [1.6, 0.28, '#d8683c'], [1.28, 0.36, '#2f7a45'], [0.93, 0.34, '#1d5531']] as const) m.box([1.76, h, 0.012], [1.02, y, 0.558], { color: c, rough: 0.35, glow: 3 })
  m.box([0.7, 0.16, 0.012], [0.62, 1.95, 0.55], WHITE)
  m.box([3.7, 0.05, 0.4], [0, 0.5, 0.3], { color: '#8a5a34', rough: 0.6 })
  for (const x of [-1.6, 0, 1.6]) m.box([0.06, 0.45, 0.34], [x, 0.26, 0.3], STEEL)
  halt(m, 2.0, -0.62)
  return m.build()
}

const bollard = () => new Model()
  .cylinder(0.085, 0.1, 0.72, [0, 0.36, 0], { color: '#1f2325', rough: 0.45, metal: 0.4 }, undefined, 10).ball(0.1, [0, 0.76, 0], { color: '#1f2325', rough: 0.4, metal: 0.4 }, [1, 0.8, 1], 10)
  .cylinder(0.094, 0.095, 0.1, [0, 0.58, 0], { color: '#f1efe6', rough: 0.4 }, undefined, 10).cylinder(0.13, 0.15, 0.07, [0, 0.035, 0], { color: '#1f2325', rough: 0.5 }, undefined, 10).build()

function boulder(seed: number, detail: number) {
  // Quarried blocks: a ball cut by a dozen planes. Welding a fine mesh keeps the faces flat and the edges worn.
  const R = random(seed), shape = new IcosahedronGeometry(1, detail)
  shape.deleteAttribute('normal')
  shape.deleteAttribute('uv')
  const g = mergeVertices(shape, 1e-3), p = g.attributes.position, lumps = Array.from({ length: 13 }, () => new Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize()), v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const k = Math.min(1.1, ...lumps.map((n, j) => (0.6 + j * 0.018) / Math.max(0.01, v.dot(n)))) * (0.985 + R() * 0.03)
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.78, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  return new Model().add(g, { color: '#ffffff', rough: 0.9, paint: true, glow: 5 }).build()
}

export function furnish(scene: Scene, data: SceneData, collision: Collision) {
  const material = modelMaterial(), scatters: Scatter[] = [], posts: number[] = [], walls: number[] = []
  const spread = (count: number, put: (out: Float32Array, i: number) => void) => { const out = new Float32Array(count * 16); for (let i = 0; i < count; i++) put(out, i); return out }

  const { lamps, stops, bollards, rocks } = data
  scatters.push(new Scatter(scene, spread(lamps.length / 4, (out, i) => {
    const [x, z, t, rise] = lamps.slice(i * 4, i * 4 + 4)
    place(out, i, x / 10, PAVEMENT + rise / 100, z / 10, t * TURN)
    if (rise < 200) posts.push(x / 10, z / 10, 0.12) // the others stand on the parapet of a flyover
  }), [{ geometry: lamp(true), material, until: 60 }, { geometry: lamp(false), material, until: 420 }], 5, 4.5))

  for (const roomy of [1, 0]) {
    const list = Array.from({ length: stops.length / 4 }, (_, i) => stops.slice(i * 4, i * 4 + 4)).filter((s) => s[3] === roomy), pole = new Model()
    halt(pole, 0, 0)
    scatters.push(new Scatter(scene, spread(list.length, (out, i) => {
      const [x, z, t] = list[i], a = t * TURN, px = x / 10, pz = z / 10
      place(out, i, px, PAVEMENT, pz, a)
      if (!roomy) return void posts.push(px, pz, 0.08)
      const at = (u: number, v: number) => [px + Math.cos(a) * u - Math.sin(a) * v, pz + Math.sin(a) * u + Math.cos(a) * v]
      walls.push(...at(-2.1, 0.6), ...at(2.1, 0.6))
      posts.push(...at(2.0, -0.62), 0.08)
    }), [{ geometry: roomy ? shelter() : pole.build(), material, until: 320 }], 3, 1.4))
  }

  scatters.push(new Scatter(scene, spread(bollards.length / 2, (out, i) => {
    place(out, i, bollards[i * 2] / 10, PAVEMENT, bollards[i * 2 + 1] / 10, 0)
    posts.push(bollards[i * 2] / 10, bollards[i * 2 + 1] / 10, 0.12)
  }), [{ geometry: bollard(), material, until: 170 }], 1, 0.4))

  const rubble = rocks.length / 4
  for (const variant of [0, 1]) {
    const mine = Array.from({ length: rubble }, (_, i) => i).filter((i) => i % 2 === variant), colors: Color[] = []
    scatters.push(new Scatter(scene, spread(mine.length, (out, k) => {
      const [x, z, row, byte] = rocks.slice(mine[k] * 4, mine[k] * 4 + 4), R = random(mine[k] * 7 + byte), size = 0.62 + R() * 0.5 + row * 0.08
      place(out, k, x / 10, [-0.35, -0.8, -1.15][row] + R() * 0.2, z / 10, R() * 6.28, size, 0.8 + R() * 0.4)
      const grey = 0.20 + R() * 0.12, wet = row === 2 ? 0.55 : 1
      colors.push(new Color(grey * 1.02 * wet, grey * wet, grey * 0.95 * wet))
    }), [{ geometry: boulder(variant + 3, 5), material, until: 45 }, { geometry: boulder(variant + 3, 1), material, until: 380 }], 1.2, 0, colors))
  }

  collision.addPosts('street', posts)
  collision.add('shelters', new Float32Array(walls), new Float32Array())
  return scatters
}
