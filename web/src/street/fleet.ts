/** Models for the ambient traffic, all nose towards -z with wheels on y = 0. */
import { CanvasTexture, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tukBody, tukFork, tukWheel } from '../ride/tuktuk'
import { Model, rounded, type Finish } from '../world/model'

type P3 = [number, number, number]
const PAINT: Finish = { color: '#ffffff', rough: 0.24, paint: true }
const GLASS: Finish = { color: '#1b2529', rough: 0.05, metal: 0.55 }
const BLACK: Finish = { color: '#141517', rough: 0.55 }
const RUBBER: Finish = { color: '#121213', rough: 0.92 }
const ALLOY: Finish = { color: '#b9bdbf', rough: 0.3, metal: 0.8 }
const HEAD: Finish = { color: '#fff4dc', rough: 0.1, glow: 1 }, TAIL: Finish = { color: '#b0140c', rough: 0.2, glow: 2 }, AMBER: Finish = { color: '#ff8a1c', rough: 0.25, glow: 3 }

export function wheel(m: Model, x: number, z: number, r: number, wide: number) {
  const s = Math.sign(x), turn: P3 = [0, 0, Math.PI / 2]
  m.add(m.torus(r - wide * 0.32, wide * 0.36, 8, 20), RUBBER, [x, r, z], [0, Math.PI / 2, 0], [1, 1, 1.35])
  m.cylinder(r * 0.66, r * 0.66, wide * 0.8, [x, r, z], ALLOY, turn, 14).cylinder(r * 0.4, r * 0.5, 0.03, [x + s * wide * 0.41, r, z], BLACK, turn, 10)
}

/** Greenhouse section: vertical-ish glass that narrows to the roof. */
const cabin = (z: number, sill: number, top: number, low: number, high: number): P3[] => {
  const b = low / 2, t = high / 2, r = Math.min(0.09, (top - sill) * 0.4)
  return [[b, sill, z], [t, top - r, z], [t - r * 1.6, top, z], [-t + r * 1.6, top, z], [-t, top - r, z], [-b, sill, z]]
}

/** Small hatchback, the kind half of Colombo drives. */
export function hatch(coarse: boolean, rolling = false) {
  const m = new Model(coarse), W = 1.66
  m.loft([[-1.86, 1.28, 0.34, 0.6, 0.12], [-1.78, 1.5, 0.27, 0.72, 0.15], [-1.3, W, 0.22, 0.86, 0.16], [-0.8, W, 0.2, 0.94, 0.14], [0.9, W, 0.2, 0.97, 0.13], [1.55, 1.62, 0.24, 0.98, 0.15], [1.78, 1.52, 0.32, 0.94, 0.16], [1.84, 1.38, 0.4, 0.86, 0.14]]
    .map(([z, w, y0, y1, r]) => rounded(w, y0, y1, z, r, 4)), PAINT)
  m.loft([cabin(-0.98, 0.9, 0.93, 1.5, 1.42), cabin(-0.38, 0.92, 1.4, 1.56, 1.24), cabin(0.2, 0.94, 1.49, 1.57, 1.26), cabin(1.0, 0.94, 1.47, 1.57, 1.24), cabin(1.42, 0.94, 1.36, 1.54, 1.2), cabin(1.74, 0.94, 0.98, 1.46, 1.36)], GLASS, { smooth: false })
  m.loft([rounded(1.16, 1.4, 1.43, -0.34, 0.015), rounded(1.2, 1.46, 1.52, 0.2, 0.03), rounded(1.18, 1.44, 1.5, 1.0, 0.03), rounded(1.14, 1.35, 1.4, 1.42, 0.02)], PAINT)
  for (const s of [-1, 1]) {
    m.tube([[s * 0.75, 0.93, -0.95], [s * 0.625, 1.38, -0.38], [s * 0.63, 1.46, 0.2], [s * 0.62, 1.44, 1.0], [s * 0.6, 1.34, 1.42], [s * 0.7, 0.96, 1.72]], 0.034, PAINT, 6, 22)
    for (const z of [0.12, 0.98]) m.tube([[s * 0.785, 0.95, z], [s * 0.635, 1.44, z + 0.02]], 0.032, BLACK, 5, 2)
    m.box([0.02, 0.02, 1.7], [s * 0.832, 0.62, 0.05], BLACK).box([0.12, 0.1, 0.16], [s * 0.89, 0.99, -0.62], PAINT)
    m.box([0.34, 0.13, 0.08], [s * 0.53, 0.67, -1.77], HEAD, [0.35, s * -0.3, 0]).box([0.29, 0.145, 0.08], [s * 0.555, 0.785, 1.823], TAIL, [0, s * 0.19, 0])
    for (const z of [-1.18, 1.16]) { m.cylinder(0.36, 0.36, 0.05, [s * 0.815, 0.32, z], BLACK, [0, 0, Math.PI / 2], 18); if (!rolling) wheel(m, s * 0.76, z, 0.29, 0.19) }
  }
  m.box([0.86, 0.12, 0.05], [0, 0.44, -1.84], BLACK).box([0.5, 0.1, 0.02], [0, 0.58, -1.862], { color: '#f3f3ee', rough: 0.5 }).box([0.5, 0.1, 0.02], [0, 0.6, 1.85], { color: '#efc42a', rough: 0.5 }).box([1.3, 0.1, 0.06], [0, 0.38, 1.82], BLACK)
  return m.build()
}

/** One-box van, white more often than not. */
export function van(coarse: boolean, rolling = false) {
  const m = new Model(coarse), W = 1.7
  m.loft([[-2.2, 1.4, 0.36, 0.78, 0.14], [-2.12, 1.6, 0.3, 0.98, 0.16], [-1.85, W, 0.26, 1.12, 0.14], [2.1, W, 0.26, 1.12, 0.12], [2.22, 1.62, 0.34, 1.1, 0.12]].map(([z, w, y0, y1, r]) => rounded(w, y0, y1, z, r, 4)), PAINT)
  m.loft([cabin(-1.98, 1.06, 1.1, 1.6, 1.54), cabin(-1.42, 1.08, 1.78, 1.66, 1.44), cabin(2.06, 1.08, 1.82, 1.66, 1.46), cabin(2.2, 1.08, 1.7, 1.62, 1.44)], GLASS, { smooth: false })
  m.loft([rounded(1.36, 1.76, 1.82, -1.42, 0.025), rounded(1.46, 1.8, 1.93, -0.8, 0.06), rounded(1.48, 1.8, 1.94, 1.9, 0.06), rounded(1.42, 1.72, 1.86, 2.18, 0.06)], PAINT)
  for (const s of [-1, 1]) {
    m.tube([[s * 0.8, 1.08, -1.94], [s * 0.73, 1.76, -1.42], [s * 0.735, 1.8, 0], [s * 0.735, 1.8, 2.06], [s * 0.8, 1.1, 2.18]], 0.05, PAINT, 6, 18)
    for (const z of [-0.72, 0.62, 2.0]) m.box([0.05, 0.78, 0.13], [s * 0.785, 1.45, z], PAINT, [0, 0, s * 0.135])
    m.box([0.1, 0.18, 0.12], [s * 0.98, 1.24, -1.62], BLACK).box([0.32, 0.17, 0.06], [s * 0.6, 0.86, -2.13], HEAD, [0.2, s * -0.25, 0]).box([0.1, 0.36, 0.05], [s * 0.72, 0.86, 2.215], TAIL)
    for (const z of [-1.3, 1.35]) { m.cylinder(0.4, 0.4, 0.05, [s * 0.835, 0.34, z], BLACK, [0, 0, Math.PI / 2], 18); if (!rolling) wheel(m, s * 0.77, z, 0.32, 0.2) }
  }
  m.box([1.0, 0.14, 0.04], [0, 0.62, -2.2], BLACK).box([0.5, 0.11, 0.02], [0, 0.45, -2.215], { color: '#f3f3ee', rough: 0.5 }).box([0.5, 0.11, 0.02], [0, 0.72, 2.235], { color: '#efc42a', rough: 0.5 }).box([1.5, 0.12, 0.08], [0, 0.36, 2.22], BLACK)
  return m.build()
}

/** Red CTB bus: 11 m, two doors on the kerb side, open sliding windows, black skirt. */
export function bus(coarse: boolean, rolling = false) {
  const m = new Model(coarse), W = 2.46, RED: Finish = { color: '#b5121b', rough: 0.32 }, CREAM: Finish = { color: '#f0dfae', rough: 0.4 }, SILVER: Finish = { color: '#b9bcbd', rough: 0.35, metal: 0.6 }
  m.loft([[-5.5, 2.2, 0.42, 1.36, 0.12], [-5.42, W, 0.36, 1.42, 0.12], [5.36, W, 0.36, 1.42, 0.1], [5.46, 2.36, 0.42, 1.4, 0.1]].map(([z, w, y0, y1, r]) => rounded(w, y0, y1, z, r, 4)), RED)
  m.loft([[-5.4, 2.28], [-5.3, 2.36], [5.3, 2.36], [5.4, 2.3]].map(([z, w]) => rounded(w, 1.38, 2.5, z, 0.05)), GLASS)
  m.loft([[-5.46, 2.2, 2.44, 2.92, 0.16], [-5.3, W, 2.42, 3.08, 0.24], [5.2, W, 2.42, 3.1, 0.24], [5.42, 2.3, 2.44, 2.96, 0.2]].map(([z, w, y0, y1, r]) => rounded(w, y0, y1, z, r, 5)), RED)
  for (const s of [-1, 1]) {
    m.box([0.03, 0.13, 10.7], [s * 1.235, 1.3, 0], CREAM).box([0.03, 0.05, 10.7], [s * 1.237, 1.12, 0], { color: '#f2b91c', rough: 0.4 }).box([0.035, 0.12, 10.6], [s * 1.232, 0.42, 0], BLACK)
    for (let i = 0; i <= 8; i++) m.box([0.05, 1.1, i % 8 ? 0.09 : 0.22], [s * 1.215, 1.93, -5.2 + i * 1.3], RED)
    for (let i = 0; i < 8; i++) m.box([0.03, 0.035, 1.22], [s * 1.2, 2.02, -4.55 + i * 1.3], SILVER)
    for (const z of [-3.5, 2.7]) { m.cylinder(0.6, 0.6, 0.06, [s * 1.215, 0.5, z], BLACK, [0, 0, Math.PI / 2], 20); if (!rolling) wheel(m, s * 1.1, z, 0.5, 0.3) }
    m.cylinder(0.12, 0.12, 0.05, [s * 0.86, 0.86, -5.49], HEAD, [Math.PI / 2, 0, 0], 16).cylinder(0.075, 0.075, 0.05, [s * 0.56, 0.86, -5.49], AMBER, [Math.PI / 2, 0, 0], 12)
    m.box([0.13, 0.3, 0.05], [s * 1.02, 0.95, 5.47], TAIL).box([0.13, 0.12, 0.05], [s * 1.02, 0.7, 5.47], AMBER)
    m.tube([[s * 1.1, 2.6, -5.42], [s * 1.36, 2.5, -5.66], [s * 1.38, 2.3, -5.66]], 0.018, BLACK, 5).box([0.2, 0.36, 0.05], [s * 1.38, 2.1, -5.66], BLACK)
  }
  for (const z of [-4.45, 0.75]) m.box([0.05, 1.98, 1.06], [-1.222, 1.42, z], { color: '#17130f', rough: 0.9 }).tube([[-1.26, 0.7, z - 0.48], [-1.26, 2.2, z - 0.48]], 0.02, SILVER, 6, 2) // doors, always open
  m.box([2.1, 0.92, 0.03], [0, 1.95, -5.43], GLASS).box([0.06, 0.96, 0.05], [0, 1.95, -5.44], RED).box([1.3, 0.3, 0.05], [0, 0.88, -5.48], BLACK)
  for (let i = 0; i < 4; i++) m.box([1.26, 0.02, 0.02], [0, 0.78 + i * 0.066, -5.51], SILVER)
  m.box([2.4, 0.2, 0.16], [0, 0.44, -5.52], { color: '#e8e6df', rough: 0.5 }).box([2.36, 0.2, 0.14], [0, 0.46, 5.48], BLACK).box([1.6, 0.6, 0.03], [0, 2.0, 5.41], GLASS)
  for (const z of [-2.6, 0.4, 3.2]) m.box([0.8, 0.07, 0.8], [0, 3.13, z], { color: '#8e1016', rough: 0.5 })
  return m.build()
}

/** Destination boards and fleet lettering, on planes laid over the bus. */
export function lettering() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const g = canvas.getContext('2d')!, local = '"Noto Sans Sinhala", "Sinhala MN", "Iskoola Pota", "Nirmala UI", sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = '#f7f1da'
  g.fillRect(0, 0, 512, 96)
  g.fillStyle = '#a10f17'
  g.fillRect(0, 0, 118, 96)
  g.fillStyle = '#fff'
  g.font = '800 66px Arial, sans-serif'
  g.fillText('100', 59, 51)
  g.fillStyle = '#16181c'
  g.font = '800 40px Arial, sans-serif'
  g.fillText('PETTAH', 315, 30, 380)
  g.font = `700 36px ${local}`
  g.fillText('පිටකොටුව', 315, 72, 380)
  g.fillStyle = '#f6d57c'
  g.font = `700 66px ${local}`
  g.fillText('ශ්‍රී ලංගම', 256, 138, 500)
  g.font = '800 56px Arial, sans-serif'
  g.fillText('S L T B', 256, 214, 500)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return new MeshStandardMaterial({ map: t, roughness: 0.45, alphaTest: 0.35, transparent: true })
}

export function busBoards() {
  const board = (v0: number, v1: number, w: number, h: number, at: P3, yaw: number) => {
    const g: BufferGeometry = new PlaneGeometry(w, h), uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (v1 + uv.getY(i) * (v0 - v1)))
    return g.rotateY(yaw).translate(...at)
  }
  return mergeGeometries([
    board(0, 0.375, 1.7, 0.32, [0, 2.7, -5.482], Math.PI), board(0, 0.375, 1.5, 0.28, [0, 2.7, 5.44], 0),
    board(0.4, 0.68, 1.9, 0.27, [1.24, 0.86, -0.6], Math.PI / 2), board(0.4, 0.68, 1.9, 0.27, [-1.24, 0.86, -1.7], -Math.PI / 2),
    board(0.7, 0.98, 1.5, 0.21, [1.245, 0.86, 1.4], Math.PI / 2), board(0.7, 0.98, 1.5, 0.21, [-1.245, 0.86, 2.2 + 1.9], -Math.PI / 2),
  ])
}

function tuk(coarse: boolean) {
  const m = tukFork(tukBody(coarse), [0, 0.215, -1.0])
  for (const at of [[0, 0.215, -1.0], [-0.575, 0.215, 0.82], [0.575, 0.215, 0.82]] as P3[]) tukWheel(m, at)
  return m.build()
}

export interface Kind {
  /** Close-up model, and the one used from 35 m on. */
  geometry: [near: BufferGeometry, far: BufferGeometry]
  decal?: { geometry: BufferGeometry; material: MeshStandardMaterial }
  count: number
  /** Distance between axles, half length and half width in metres. */
  base: number
  long: number
  wide: number
  /** Top speed factor and smallest road rank it uses. */
  pace: number
  rank: number
  colors: string[]
}

/** 60 vehicles in the mix Colombo has. */
export const createFleet = (): Kind[] => [
  { geometry: [tuk(false), tuk(true)], count: 25, base: 1.9, long: 1.35, wide: 0.66, pace: 0.86, rank: 0, colors: ['#b01818', '#0f7a3a', '#1547a0', '#d9a012', '#141517', '#b01818', '#0f7a3a'] },
  { geometry: [bus(false), bus(true)], decal: { geometry: busBoards(), material: lettering() }, count: 9, base: 6.0, long: 5.6, wide: 1.25, pace: 0.8, rank: 1, colors: ['#ffffff'] },
  { geometry: [hatch(false), hatch(true)], count: 17, base: 2.4, long: 1.9, wide: 0.85, pace: 1, rank: 0, colors: ['#e9ebea', '#b9bfc3', '#22262b', '#7d0f16', '#23406b', '#e9ebea', '#8d9398'] },
  { geometry: [van(false), van(true)], count: 9, base: 2.7, long: 2.25, wide: 0.88, pace: 0.95, rank: 0, colors: ['#eeeeea', '#eeeeea', '#a9aeb0', '#2d3f52'] },
]
