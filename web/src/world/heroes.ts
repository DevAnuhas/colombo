/** Everything modelled by hand: the shrines here and in redMosque.ts, the towers and public buildings in landmarks/. */
import { Mesh, type Material, type Scene } from 'three'
import type { Collision } from '../ride/Collision'
import type { Manifest } from '../tiles/format'
import { geometryOf } from '../tiles/TileStreamer'
import { landmarks } from './landmarks'
import { Site } from './landmarks/site'
import { Model, modelMaterial, type Finish } from './model'
import { redMosque } from './redMosque'
import { MIRRORED } from './water'

type P3 = [number, number, number]
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Piecewise-linear profile lookup. */
function profile(rows: [number, number][]) {
  return (y: number) => {
    for (let i = 0; i + 1 < rows.length; i++) if (y <= rows[i + 1][0]) return lerp(rows[i][1], rows[i + 1][1], Math.max(0, (y - rows[i][0]) / (rows[i + 1][0] - rows[i][0])))
    return rows.at(-1)![1]
  }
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

const CELL = 500 // metres; what stands in one cell becomes one mesh

export function addHeroes(scene: Scene, { heroes }: Manifest, facade: Material, collision: Collision, replaced: ReadonlySet<string> = new Set()) {
  const material = modelMaterial()
  const settle = (mesh: Mesh) => {
    mesh.castShadow = mesh.receiveShadow = true
    mesh.layers.enable(MIRRORED)
    mesh.updateMatrixWorld()
    mesh.matrixAutoUpdate = false
    scene.add(mesh)
  }
  const stand = (geometry: ReturnType<Model['build']>, [x, z]: [number, number], turn: number) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, 0, z)
    mesh.rotation.y = turn
    settle(mesh)
  }
  stand(seemaMalaka(), heroes.seema_malaka.at, 0.675)
  if (!replaced.has('red_mosque')) stand(redMosque(), heroes.red_mosque.at, 0)

  const sites = new Map<string, Site>()
  for (const { name, at, draw } of landmarks(heroes)) {
    if (replaced.has(name)) continue
    const [x, z] = at.map((v) => (Math.floor(v / CELL) + 0.5) * CELL), key = `${x},${z}`
    let site = sites.get(key)
    if (!site) sites.set(key, (site = new Site(x, z)))
    draw(site)
  }
  for (const [id, site] of sites) {
    const data = site.finish(), mesh = new Mesh(geometryOf(data), facade)
    mesh.name = `landmarks:${id}`
    mesh.position.set(site.x0, 0, site.z0)
    mesh.scale.setScalar(data.scale)
    settle(mesh)
    collision.add(mesh.name, Float32Array.from(site.obstacles), new Float32Array())
  }
}
