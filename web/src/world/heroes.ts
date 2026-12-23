/** Landmarks too particular for the building kit: Lotus Tower, Seema Malaka and the Red Mosque. */
import { Mesh, type Scene } from 'three'
import type { Manifest } from '../tiles/format'
import { Model, modelMaterial, type Finish } from './model'
import { redMosque } from './redMosque'
import { MIRRORED } from './water'

type P3 = [number, number, number]
const TAU = Math.PI * 2
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const hex = (a: string, b: string, t: number) => '#' + [1, 3, 5].map((i) => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t)).toString(16).padStart(2, '0')).join('')

/** Horizontal section, counter-clockwise from above when read towards +y. */
const ring = (y: number, radius: (a: number) => number, sides: number): P3[] =>
  Array.from({ length: sides }, (_, k) => { const a = (-k / sides) * TAU, r = radius(a); return [Math.cos(a) * r, y, Math.sin(a) * r] })

/** Piecewise-linear profile lookup. */
function profile(rows: [number, number][]) {
  return (y: number) => {
    for (let i = 0; i + 1 < rows.length; i++) if (y <= rows[i + 1][0]) return lerp(rows[i][1], rows[i + 1][1], Math.max(0, (y - rows[i][0]) / (rows[i + 1][0] - rows[i][0])))
    return rows.at(-1)![1]
  }
}

function lotusTower() {
  const m = new Model()
  const STONE: Finish = { color: '#d9d6cd', rough: 0.7 }, GOLD: Finish = { color: '#e0b04a', rough: 0.3, metal: 0.75 }, WHITE: Finish = { color: '#e9ebea', rough: 0.45 }

  // Lotus throne: two tiers that flare outwards, clad in petal-shaped glass.
  const drum = (rows: [number, number][], f: Finish, sides = 64) => m.loft(rows.map(([y, r]) => ring(y, () => r, sides)), f, { caps: false, smooth: false })
  drum([[-1, 37], [0.6, 37]], STONE)
  drum([[0.6, 34.5], [9.2, 40]], { color: '#6d4a68', rough: 0.12, metal: 0.7 })
  drum([[9.2, 40.6], [10.2, 40.6]], STONE)
  drum([[10.2, 36], [18.8, 41.6]], { color: '#7c4d73', rough: 0.12, metal: 0.7 })
  drum([[18.8, 42.2], [19.9, 42.2]], STONE)
  drum([[19.9, 42.2], [19.95, 26]], STONE)
  drum([[9.2, 34], [9.25, 40.6]], STONE)
  drum([[19.95, 26], [23, 24], [23.05, 13]], { color: '#c3c6c0', rough: 0.6 })
  for (const [y0, y1, r0, r1, count, shift] of [[0.6, 9.4, 34.9, 41.2, 32, 0], [10.2, 19.2, 36.4, 42.9, 32, 0.5]]) for (let i = 0; i < count; i++) {
    const a = ((i + shift) / count) * TAU, w = (0.46 / count) * TAU
    for (let k = 0; k < 4; k++) {
      const [v0, v1] = [k / 4, (k + 1) / 4], at = (v: number, s: number): P3 => { const h = w * Math.sqrt(Math.max(0, 1 - v ** 2.4)), r = lerp(r0, r1, v) + 0.35; return [Math.cos(a + s * h) * r, lerp(y0, y1, v), Math.sin(a + s * h) * r] }
      m.loft([[at(v0, 1), at(v0, -1)], [at(v1, 1), at(v1, -1)]], { color: hex('#f0c9a4', '#c0458c', v0), rough: 0.22, metal: 0.35 }, { closed: false, caps: false, smooth: false })
    }
  }

  // Stem: eight ribs that splay into roots at the bottom.
  const stem = profile([[18, 17.5], [30, 13.2], [48, 10.6], [80, 9.1], [150, 7.9], [196, 7.5], [207, 8.6]])
  const levels = [18, 23, 30, 38, 48, 62, 80, 104, 130, 156, 180, 196, 207]
  for (let i = 0; i + 1 < levels.length; i++) {
    const flute = (y: number) => ring(y, (a) => stem(y) * (0.90 + 0.13 * Math.max(0, Math.cos(a * 8)) ** 0.7 + (y < 60 ? (0.16 * (60 - y)) / 42 * Math.max(0, Math.cos(a * 8)) ** 2 : 0)), 64)
    m.loft([flute(levels[i]), flute(levels[i + 1])], { color: hex('#7fa98a', '#b9cfae', i / levels.length), rough: 0.55 }, { caps: false, smooth: false })
  }
  for (const y of [62, 104, 150, 188]) drum([[y, stem(y) * 1.06], [y + 0.9, stem(y) * 1.06]], WHITE, 48)

  // Flower: a glass heart wrapped in 32 petals, pink at the base and running to pale yellow at the tips.
  const heart = profile([[205, 8.4], [210, 12.2], [217, 17.0], [226, 20.4], [235, 21.0], [244, 19.0], [252, 15.0], [259, 10.4], [265, 7.2]])
  const rows = Array.from({ length: 21 }, (_, i) => 205 + i * 3)
  for (let i = 0; i + 1 < rows.length; i++) m.loft([ring(rows[i], () => heart(rows[i]), 48), ring(rows[i + 1], () => heart(rows[i + 1]), 48)], { color: i % 2 ? '#5b3358' : '#74406c', rough: 0.1, metal: 0.8 }, { caps: false, smooth: false })
  const cup = profile([[205, 9.6], [211, 14.0], [218, 18.6], [226, 21.8], [234, 23.2], [243, 23.0], [252, 21.2], [262, 18.4]])
  const petals = (count: number, y0: number, y1: number, shift: number, lift: number, flare: number, wide: number) => {
    for (let i = 0; i < count; i++) {
      const a = ((i + shift) / count) * TAU, w = (wide / count) * TAU, bits = 8
      const at = (v: number, s: number): P3 => {
        // Widest a third of the way up, drawn out to a point, cupped across and curling out at the tip.
        const y = lerp(y0, y1, v - 0.04 * v * s * s), h = w * (0.62 + 0.38 * Math.sin(Math.min(1, v * 2.4) * Math.PI / 2)) * (1 - v ** 2.5) ** 0.8, r = cup(y) + lift - 1.5 * s * s * (1 - v) + flare * v ** 4
        return [Math.cos(a + s * h) * r, y, Math.sin(a + s * h) * r]
      }
      for (let k = 0; k < bits; k++) {
        const v0 = k / bits, v1 = (k + 1) / bits, row = (v: number) => [1, 0.45, 0, -0.45, -1].map((s) => at(v, s))
        m.loft([row(v0), row(v1)], { color: v0 < 0.5 ? hex('#7d2467', '#c9478f', v0 / 0.5) : hex('#c9478f', '#f3c57f', (v0 - 0.5) / 0.5), rough: 0.16, metal: 0.4 }, { closed: false, caps: false, smooth: false })
      }
      for (const s of [-1, 1]) m.tube(Array.from({ length: 9 }, (_, k) => at(k / 8, s)), 0.17, GOLD, 4, 12)
    }
  }
  petals(16, 218, 264, 0.5, -1.2, 1.6, 0.56)
  petals(8, 209, 253, 0, 0.4, 3.4, 0.52)
  petals(8, 204.5, 239, 0.5, 1.5, 4.6, 0.46)

  // Tower house roof, observation rail and the mast: square concrete, square steel, octagonal steel, square tip.
  drum([[263, 9.4], [265.2, 9.4], [265.3, 2]], WHITE, 32)
  drum([[266.6, 9.2], [266.8, 9.2]], GOLD, 32)
  const mast = (y0: number, y1: number, w: number, f: Finish, sides = 4) => m.cylinder((w * 0.92) / Math.SQRT2, w / Math.SQRT2, y1 - y0, [0, (y0 + y1) / 2, 0], f, [0, Math.PI / 4, 0], sides)
  mast(265, 292, 4.4, { color: '#dcdcd6', rough: 0.7 })
  for (let i = 0; i < 4; i++) mast(292 + i * 7.7, 299.7 + i * 7.7, 2.5 - i * 0.12, i % 2 ? WHITE : { color: '#c4402c', rough: 0.5 })
  mast(322.8, 341, 1.5, WHITE, 8)
  mast(341, 356, 0.75, { color: '#c4402c', rough: 0.5 })
  for (const y of [292, 307, 322.8, 341]) drum([[y - 0.3, 2.3], [y + 0.3, 2.3]], WHITE, 16)
  const tower = m.build()
  // Only the tower receives the programmable light display (modelMaterial).
  const finish = tower.attributes.finish
  for (let i = 0; i < finish.count; i++) finish.setZ(i, 7)
  return tower
}

const TIMBER: Finish = { color: '#4a2c1a', rough: 0.55 }, CORAL: Finish = { color: '#e6e1d4', rough: 0.8 }, BRONZE: Finish = { color: '#7a6034', rough: 0.35, metal: 0.8 }, GILT: Finish = { color: '#e3b341', rough: 0.25, metal: 0.85 }

/** Kandyan roof: tile courses step up a profile that is shallow at the eaves and steep towards the ridge. */
function kandyanRoof(m: Model, x: number, z: number, hw: number, hd: number, rows: [inset: number, y: number][]) {
  const section = (k: number, y: number): P3[] => [[x + hw - k, y, z - hd + k], [x - hw + k, y, z - hd + k], [x - hw + k, y, z + hd - k], [x + hw - k, y, z + hd - k]]
  const at = profile(rows.map(([k, y]) => [k, y]))
  const from = rows[0][0], to = rows.at(-1)![0], courses = Math.max(6, Math.round((to - from) / 0.42))
  for (let i = 0; i < courses; i++) {
    const k0 = lerp(from, to, i / courses), k1 = lerp(from, to, (i + 1) / courses), y0 = at(k0), y1 = at(k1)
    const blue: Finish = { color: '#1c5a96', rough: 0.24, metal: 0.1, glow: 4 }
    m.loft([section(k0, y0), section(k1, y1)], blue, { caps: false, smooth: false })
  }
  m.box([(hw - from) * 2 - 0.1, 0.1, (hd - from) * 2 - 0.1], [x, rows[0][1] - 0.06, z], TIMBER)
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) m.tube(rows.map(([k, y]) => [x + sx * (hw - k), y + 0.09, z + sz * (hd - k)] as P3), 0.1, { color: '#2f7cc0', rough: 0.25 }, 5, 10)
}

function pavilion(m: Model, x: number, z: number, w: number, d: number, tiers: 1 | 2, plinth = 0.55) {
  const hw = w / 2, hd = d / 2, g = 0.12, floor = g + plinth, post = 2.9
  m.box([w + 1.2, plinth, d + 1.2], [x, g + plinth / 2, z], CORAL).box([w + 1.6, 0.14, d + 1.6], [x, g + 0.07, z], { color: '#b9b3a4', rough: 0.85 })
  const spans = (l: number) => Math.max(2, Math.round(l / 2.2))
  for (const [len, half, along] of [[w, hd, true], [d, hw, false]] as const) for (const s of [-1, 1]) for (let i = 0; i <= spans(len); i++) {
    const u = -len / 2 + (i / spans(len)) * len, px = along ? x + u : x + s * half, pz = along ? z + s * half : z + u
    m.box([0.2, post, 0.2], [px, floor + post / 2, pz], TIMBER).box([0.34, 0.16, 0.34], [px, floor + post - 0.2, pz], TIMBER)
    if (i === spans(len) || (along && s > 0 && i === Math.floor(spans(len) / 2))) continue
    const step = len / spans(len), cx = along ? px + step / 2 : px, cz = along ? pz : pz + step / 2
    m.box(along ? [step, 0.08, 0.1] : [0.1, 0.08, step], [cx, floor + 0.95, cz], TIMBER).box(along ? [step, 0.08, 0.1] : [0.1, 0.08, step], [cx, floor + 0.18, cz], TIMBER)
    for (let k = 1; k < 7; k++) { const o = (k / 7 - 0.5) * step; m.cylinder(0.035, 0.035, 0.74, along ? [cx + o, floor + 0.56, cz] : [cx, floor + 0.56, cz + o], TIMBER, [0, 0, 0], 5) } // turned spindles
  }
  // Panelled inner room.
  m.box([w * 0.62, post, d * 0.62], [x, floor + post / 2, z], { color: '#6b4426', rough: 0.6 })
  const eave = floor + post - 0.25, k = Math.min(hw, hd), o = 1.35
  if (tiers === 1) {
    kandyanRoof(m, x, z, hw + o, hd + o, [[0, eave], [k * 0.42, eave + k * 0.24], [k * 0.8, eave + k * 0.72], [k + o - 0.12, eave + k * 1.42]])
    m.cylinder(0.02, 0.14, 0.9, [x, eave + k * 1.42 + 0.4, z], GILT, [0, 0, 0], 8)
  } else {
    kandyanRoof(m, x, z, hw + o, hd + o, [[0, eave], [k * 0.36, eave + k * 0.17], [k * 0.62, eave + k * 0.40]])
    const y = eave + k * 0.36, iw = hw + o - k * 0.62, id = hd + o - k * 0.62
    m.box([iw * 2 - 0.3, k * 0.2, id * 2 - 0.3], [x, y + k * 0.09, z], TIMBER)
    const top = y + k * 0.16, b = Math.min(iw, id) + 0.7
    kandyanRoof(m, x, z, iw + 0.7, id + 0.7, [[0, top], [b * 0.34, top + b * 0.26], [b * 0.7, top + b * 0.86], [b - 0.1, top + b * 1.6]])
    m.cylinder(0.02, 0.18, 1.3, [x, top + b * 1.6 + 0.55, z], GILT, [0, 0, 0], 8).ball(0.2, [x, top + b * 1.6 + 0.1, z], GILT)
  }
}

function buddha(m: Model, x: number, z: number, turn: number, s = 1) {
  const f = (a: number, b: number): P3 => [x + (Math.cos(turn) * a + Math.sin(turn) * b) * s, 0, z + (-Math.sin(turn) * a + Math.cos(turn) * b) * s]
  const at = (y: number, a = 0, b = 0): P3 => { const p = f(a, b); return [p[0], 0.12 + y * s, p[2]] }
  m.cylinder(0.42 * s, 0.5 * s, 0.5 * s, at(0.25), CORAL, [0, 0, 0], 10)
  m.ball(0.44 * s, at(0.62), BRONZE, [1, 0.34, 0.8], 10).ball(0.26 * s, at(0.92), BRONZE, [0.95, 1.25, 0.7], 10).ball(0.135 * s, at(1.33), BRONZE, [1, 1.2, 1], 10).cylinder(0.005, 0.05 * s, 0.14 * s, at(1.52), GILT, [0, 0, 0], 6)
}

function seemaMalaka() {
  const m = new Model()
  // Local axes follow the platforms: x along the long side of the preaching hall.
  pavilion(m, 0, 0, 11.2, 11, 2, 0.7)
  pavilion(m, 0.98, -22.6, 7.2, 7.6, 1)
  pavilion(m, -3.7, 29.6, 5.4, 9, 1)
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) { buddha(m, s * 7.35, -5.5 + i * 2.2, 0); if (i < 5) buddha(m, -4.4 + i * 2.2, s * 7.4, 0) }
  // White dagoba with a gilded spire on the southern platform.
  const [dx, dz] = [-9.7, 19.2]
  m.cylinder(2.2, 2.3, 0.4, [dx, 0.32, dz], CORAL, [0, 0, 0], 24).cylinder(1.95, 2.05, 0.35, [dx, 0.68, dz], CORAL, [0, 0, 0], 24)
  m.ball(1.7, [dx, 1.5, dz], { color: '#f3f1ea', rough: 0.5 }, [1, 1.05, 1], 26).box([0.9, 0.62, 0.9], [dx, 3.45, dz], { color: '#f3f1ea', rough: 0.5 }).cylinder(0.03, 0.36, 2.3, [dx, 4.85, dz], GILT, [0, 0, 0], 12)
  return m.build()
}

export function addHeroes(scene: Scene, { heroes }: Manifest, replaced: ReadonlySet<string> = new Set()) {
  const material = modelMaterial()
  const stand = (geometry: ReturnType<Model['build']>, [x, z]: [number, number], turn: number) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, 0, z)
    mesh.rotation.y = turn
    mesh.castShadow = mesh.receiveShadow = true
    mesh.layers.enable(MIRRORED)
    mesh.updateMatrixWorld()
    mesh.matrixAutoUpdate = false
    scene.add(mesh)
  }
  if (!replaced.has('lotus_tower')) stand(lotusTower(), heroes.lotus_tower, 0)
  stand(seemaMalaka(), heroes.seema_malaka, 0.675)
  if (!replaced.has('red_mosque')) stand(redMosque(), heroes.red_mosque, 0)
}
