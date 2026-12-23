/** Tree models made of tubes and leaf cards, the leaf atlas they share, and the material that sways them. */
import { BufferAttribute, BufferGeometry, CustomBlending, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, MeshLambertMaterial, OneFactor, RGBAFormat, ShaderChunk, SRGBColorSpace, ZeroFactor, type IUniform, type WebGLProgramParametersWithUniforms } from 'three'
import { NOISE, NOISE_MAP } from './atmosphere'

const CELL = 512
type V = [number, number, number]
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

export function random(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Atlas cells: 0 palm frond, 1 rain-tree sprays, 2 broad leaves, 3 flowering shrub. */
function leafAtlas() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = CELL * 2
  const g = canvas.getContext('2d', { willReadFrequently: true })!, R = random(11)
  const green = (h: number, s: number, l: number) => `hsl(${h + (R() - 0.5) * 16} ${s + (R() - 0.5) * 14}% ${l + (R() - 0.5) * 13}%)`
  const leaf = (x: number, y: number, a: number, long: number, wide: number, fill: string) => {
    g.save()
    g.translate(x, y)
    g.rotate(a)
    g.fillStyle = fill
    g.beginPath()
    g.moveTo(0, 0)
    g.quadraticCurveTo(wide, -long * 0.45, 0, -long)
    g.quadraticCurveTo(-wide, -long * 0.45, 0, 0)
    g.fill()
    g.restore()
  }
  const cell = (i: number, draw: () => void) => {
    g.save()
    g.translate((i % 2) * CELL, Math.floor(i / 2) * CELL)
    g.beginPath()
    g.rect(2, 2, CELL - 4, CELL - 4)
    g.clip()
    draw()
    g.restore()
  }
  cell(0, () => { // one frond, base at the bottom edge
    for (let i = 0; i < 92; i++) {
      const t = i / 92, y = CELL * (0.985 - t * 0.95), long = CELL * 0.46 * Math.sin(Math.PI * Math.min(0.97, 0.2 + t * 0.78)) ** 0.75
      for (const side of [-1, 1]) leaf(CELL / 2, y, side * (1.18 - t * 0.78 + (R() - 0.5) * 0.12), long, 6.5, green(94, 40, 25 + t * 8))
    }
    g.strokeStyle = '#7d8a44'
    g.lineWidth = 9
    g.beginPath()
    g.moveTo(CELL / 2, CELL)
    g.lineTo(CELL / 2, CELL * 0.06)
    g.stroke()
  })
  const spray = (count: number, twig: (x: number, y: number, a: number, k: number) => void) => () => {
    for (let i = 0; i < count; i++) {
      const a = R() * 6.283, d = Math.sqrt(R()) * CELL * 0.33
      twig(CELL / 2 + Math.cos(a) * d, CELL / 2 + Math.sin(a) * d, a + Math.PI / 2 + (R() - 0.5) * 1.5, i / count)
    }
  }
  cell(1, spray(150, (x, y, a, k) => { // feathery compound leaves
    for (let j = 0; j < 8; j++) for (const side of [-1, 1]) {
      const px = x + Math.sin(a) * j * 7, py = y - Math.cos(a) * j * 7
      leaf(px, py, a + side * 1.05, 18 - j * 1.0, 6.5, green(92, 40, 17 + k * 17))
    }
  }))
  cell(2, spray(400, (x, y, a, k) => {
    leaf(x, y, a, 34 + R() * 20, 12, green(102, 40, 14 + k * 17))
    g.strokeStyle = 'rgba(190,205,120,.25)'
    g.lineWidth = 1.2
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.sin(a) * 32, y - Math.cos(a) * 32)
    g.stroke()
  }))
  cell(3, () => {
    spray(170, (x, y, a, k) => leaf(x, y, a, 44 + R() * 22, 17, green(100, 46, 17 + k * 18)))()
    for (let i = 0; i < 17; i++) {
      const x = CELL * (0.2 + R() * 0.6), y = CELL * (0.2 + R() * 0.6)
      for (let j = 0; j < 5; j++) leaf(x, y, j * 1.257, 17, 13, `hsl(${346 + R() * 20} 78% ${46 + R() * 10}%)`)
    }
  })
  // Give transparent texels the colour of leaves, or mipmaps bleed black outlines into the crowns.
  const image = g.getImageData(0, 0, CELL * 2, CELL * 2), d = image.data
  for (let c = 0; c < 4; c++) {
    let r = 0, gg = 0, b = 0, n = 0
    const each = (f: (k: number) => void) => { for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) f(((y + Math.floor(c / 2) * CELL) * CELL * 2 + x + (c % 2) * CELL) * 4) }
    each((k) => { if (d[k + 3] > 200) { r += d[k]; gg += d[k + 1]; b += d[k + 2]; n++ } })
    each((k) => { if (d[k + 3] < 40) { d[k] = r / n; d[k + 1] = gg / n; d[k + 2] = b / n } })
  }
  const t = new DataTexture(new Uint8Array(d.buffer), CELL * 2, CELL * 2, RGBAFormat)
  t.colorSpace = SRGBColorSpace
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

class Plant {
  private pos: number[] = []
  private nrm: number[] = []
  private uv: number[] = []
  /** Leaf (1) or bark (0), sway, how much light reaches it, phase. */
  private leaf: number[] = []
  private col: number[] = []
  private idx: number[] = []
  bark: V = [0.2, 0.16, 0.12]

  vert(p: V, n: V, u: number, v: number, leaf: number, sway: number, light: number, phase: number, c: V = [1, 1, 1]) {
    this.pos.push(...p)
    this.nrm.push(...n)
    this.uv.push(u, v)
    this.leaf.push(leaf, sway, light, phase)
    this.col.push(...c)
    return this.pos.length / 3 - 1
  }
  tube(path: { p: V; r: number; sway: number }[], sides: number) {
    let before: number[] = []
    path.forEach(({ p, r, sway }, i) => {
      const dir = unit(add(path[Math.min(i + 1, path.length - 1)].p, path[Math.max(i - 1, 0)].p, -1)), x = unit(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), y = cross(dir, x)
      const ring = Array.from({ length: sides + 1 }, (_, k) => {
        const a = (k / sides) * 6.28318, n = add([x[0] * Math.cos(a), x[1] * Math.cos(a), x[2] * Math.cos(a)], y, Math.sin(a))
        return this.vert(add(p, n, r), n, (k / sides) * r * 6.28, i, 0, sway, 1, 0, this.bark)
      })
      for (let k = 0; i && k < sides; k++) this.idx.push(before[k], ring[k], before[k + 1], before[k + 1], ring[k], ring[k + 1])
      before = ring
    })
  }
  /** Square leaf card spanned by X and Y; `out` bends its shading normal towards the crown surface. */
  card(c: V, X: V, Y: V, out: V, cell: number, sway: number, light: number, phase: number, tint: V) {
    const at = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) =>
      this.vert(add(add(c, X, a), Y, b), unit(add(add(out, X, a * 0.16), Y, b * 0.16)), ((cell % 2) + 0.5 + a * 0.485) / 2, (Math.floor(cell / 2) + 0.5 + b * 0.485) / 2, 1, sway, light, phase, tint))
    this.idx.push(at[0], at[1], at[2], at[0], at[2], at[3])
  }
  blob(c: V, r: number, color: V, sway: number) {
    const top = this.vert(add(c, [0, r, 0]), [0, 1, 0], 0, 0, 0, sway, 1, 0, color), low = this.vert(add(c, [0, -r, 0]), [0, -1, 0], 0, 0, 0, sway, 0.6, 0, color)
    const ring = [0, 1, 2, 3, 4].map((k) => { const n: V = [Math.cos(k * 1.2566), 0, Math.sin(k * 1.2566)]; return this.vert(add(c, n, r), n, 0, 0, 0, sway, 0.9, 0, color) })
    ring.forEach((a, k) => this.idx.push(top, ring[(k + 1) % 5], a, low, a, ring[(k + 1) % 5]))
  }
  strip(rows: { l: V; m: V; r: V; n: V; v: number }[], sway: (v: number) => number, light: number, phase: number, tint: V) {
    let before: number[] = []
    for (const { l, m, r, n, v } of rows) {
      const row = [l, m, r].map((p, k) => this.vert(p, n, (0.03 + k * 0.47) / 2, (1 - v * 0.98 - 0.01) / 2, 1, sway(v), light * (0.6 + 0.4 * v), phase, tint))
      if (before.length) for (const k of [0, 1]) this.idx.push(before[k], before[k + 1], row[k + 1], before[k], row[k + 1], row[k])
      before = row
    }
  }
  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3))
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2))
    g.setAttribute('leaf', new BufferAttribute(new Float32Array(this.leaf), 4))
    g.setAttribute('shade', new BufferAttribute(new Float32Array(this.col), 3))
    g.setIndex(this.idx)
    return g
  }
}

/** Coconut palm, 12 m tall at scale 1, crown on a curved, leaning trunk. Detail runs from 0 (near) to 2 (far). */
export function palm(seed: number, detail: number) {
  const R = random(seed * 97 + 5), p = new Plant(), H = 11.4
  p.bark = [0.30, 0.265, 0.22]
  const lean = 0.7 + R() * 1.9, bend = R() * 0.7
  const at = (t: number): V => [lean * t ** (1.4 + bend), H * t, 0.35 * Math.sin(t * 3) * bend]
  const steps = [8, 4, 2][detail]
  p.tube(Array.from({ length: steps + 1 }, (_, i) => { const t = i / steps; return { p: add(at(t), [0, t ? 0 : -0.3, 0]), r: 0.13 + 0.11 * (1 - t) ** 3 + (i === 0 ? 0.07 : 0), sway: t * t * 0.35 } }), [8, 5, 3][detail])
  const top = at(1), fronds = [26, 15, 8][detail], bits = [6, 3, 2][detail]
  for (let i = 0; i < fronds; i++) {
    const t = i / fronds, a = i * 2.39996 + R() * 0.35, dead = t > 0.93 && detail < 2
    const rise = 1.22 - t * 1.75 - (dead ? 0.35 : 0), long = (3.9 + R() * 0.9) * (detail === 2 ? 1.05 : 1), wide = [0.78, 0.86, 1.25][detail]
    const dir: V = [Math.cos(a), 0, Math.sin(a)], side: V = [-Math.sin(a), 0, Math.cos(a)]
    let q: V = add(top, [0, 0.1, 0]), pitch = rise
    const rows = []
    for (let k = 0; k <= bits; k++) {
      const v = k / bits, n = unit(add([0, Math.cos(pitch), 0], dir, -Math.sin(pitch))), w = wide * (0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, 0.25 + v * 0.7)))
      const sag = -w * (0.34 + 0.25 * v) // leaflets hang from the midrib
      rows.push({ m: q, l: add(add(q, side, -w), n, sag), r: add(add(q, side, w), n, sag), n: unit(add(n, dir, 0.35)), v })
      q = add(add(q, dir, (Math.cos(pitch) * long) / bits), [0, (Math.sin(pitch) * long) / bits, 0])
      pitch -= (1.35 + 0.5 * R()) / bits * (0.55 + v)
    }
    p.strip(rows, (v) => 0.35 + v * v * 0.8, dead ? 0.8 : 0.72 + 0.28 * (1 - t), R(), dead ? [1.35, 0.82, 0.42] : [0.94 + 0.2 * R(), 1, 0.8])
  }
  if (detail === 0) for (let i = 0; i < 9; i++) {
    const a = R() * 6.28
    p.blob(add(top, [Math.cos(a) * 0.3, -0.35 - R() * 0.35, Math.sin(a) * 0.3]), 0.15, i % 3 ? [0.55, 0.26, 0.04] : [0.18, 0.26, 0.06], 0.35)
  }
  return p.build()
}

interface Shape { height: number; radius: number; base: number; crown: number; puffs: number; cell: number; trunk: number; limbs: number; tint: V; cards: [number, number, number]; size: [number, number, number] }
const RAIN: Shape = { height: 12.5, radius: 7.6, base: 6.4, crown: 5.0, puffs: 16, cell: 1, trunk: 0.42, limbs: 7, tint: [1, 1, 0.86], cards: [24, 9, 2], size: [2.0, 2.9, 4.7] }
const BROAD: Shape = { height: 9.6, radius: 4.4, base: 3.2, crown: 6.2, puffs: 10, cell: 2, trunk: 0.24, limbs: 5, tint: [1, 1, 0.9], cards: [22, 8, 2], size: [1.6, 2.3, 3.7] }
const BUSH: Shape = { height: 1.7, radius: 0.95, base: 0.35, crown: 1.2, puffs: 4, cell: 3, trunk: 0, limbs: 0, tint: [1, 1, 1], cards: [12, 6, 3], size: [0.7, 0.9, 1.1] }

/** Crown built from puffs of leaf cards on spreading limbs: an umbrella for rain trees, a dome for mango and bo. */
function broadleaf(s: Shape, seed: number, detail: number) {
  const R = random(seed * 131 + s.puffs), p = new Plant(), middle: V = [0, s.base + s.crown * 0.35, 0]
  p.bark = [0.165, 0.142, 0.115]
  const puffs = Array.from({ length: s.puffs }, (_, i) => {
    const ring = i / s.puffs, a = i * 2.39996 + R() * 0.5, d = Math.sqrt(ring) * s.radius * 0.80
    const dome = Math.sqrt(Math.max(0, 1 - (d / s.radius) ** 2)), c: V = [Math.cos(a) * d, s.base + s.crown * (0.18 + 0.52 * dome) + (R() - 0.5) * s.crown * 0.14, Math.sin(a) * d]
    return { c, r: s.radius * (0.30 + 0.10 * R()) }
  })
  if (s.trunk) {
    const fork: V = [(R() - 0.5) * 0.5, s.base * 0.42, (R() - 0.5) * 0.5], sides = [8, 5, 3][detail]
    p.tube([{ p: [0, -0.3, 0], r: s.trunk * 1.5, sway: 0 }, { p: [0, 0.6, 0], r: s.trunk * 1.05, sway: 0 }, { p: fork, r: s.trunk * 0.86, sway: 0.02 }], sides)
    if (detail < 2) for (const { c } of puffs.filter((_, i) => i % Math.ceil(s.puffs / s.limbs) === 0 || i > s.puffs - 4)) {
      const knee = add(add(fork, [c[0] * 0.42, (c[1] - fork[1]) * 0.62, c[2] * 0.42]), [(R() - 0.5) * 0.4, 0, (R() - 0.5) * 0.4])
      p.tube([{ p: fork, r: s.trunk * 0.55, sway: 0.02 }, { p: knee, r: s.trunk * 0.3, sway: 0.1 }, { p: c, r: s.trunk * 0.09, sway: 0.3 }], detail ? 3 : 5)
    }
  }
  const n = s.cards[detail], size = s.size[detail]
  for (const { c, r } of puffs) {
    const phase = R()
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996 + phase * 6.28, k = Math.sqrt(1 - y * y), d: V = [Math.cos(a) * k, y * 0.72, Math.sin(a) * k]
      const at = add(c, d, r * (0.62 + 0.3 * R())), out = unit(add(unit(add(at, middle, -1)), d, 0.8)), roll = R() * 6.28
      const face = unit(add(add(d, [R() - 0.5, R() - 0.5, R() - 0.5], 0.9), [0, 0.25, 0])), X0 = unit(cross(face, [0.01, 1, 0.02])), Y0 = cross(face, X0)
      const X = add([X0[0] * Math.cos(roll), X0[1] * Math.cos(roll), X0[2] * Math.cos(roll)], Y0, Math.sin(roll)), Y = add([Y0[0] * Math.cos(roll), Y0[1] * Math.cos(roll), Y0[2] * Math.cos(roll)], X0, -Math.sin(roll))
      const depth = Math.min(1, Math.hypot(at[0] / s.radius, (at[1] - middle[1]) / s.crown, at[2] / s.radius)), k2 = size * (0.8 + 0.4 * R()) * 0.5
      const light = Math.min(1, 0.32 + 0.5 * depth + 0.32 * Math.max(0, d[1])), warm = 0.86 + R() * 0.3
      p.card(at, [X[0] * k2, X[1] * k2, X[2] * k2], [Y[0] * k2, Y[1] * k2, Y[2] * k2], out, s.cell, 0.3 + 0.4 * depth, light, phase, [s.tint[0] * warm, s.tint[1], s.tint[2]])
    }
  }
  return p.build()
}
export const rainTree = (seed: number, detail: number) => broadleaf(RAIN, seed, detail)
export const mango = (seed: number, detail: number) => broadleaf(BROAD, seed, detail)
export const shrub = (seed: number, detail: number) => broadleaf(BUSH, seed, detail)

const WIND = /* glsl */ `
#ifdef USE_INSTANCING
{
  vec3 root = instanceMatrix[3].xyz;
  float gust = 0.55 + 0.45 * sin(uTime * 0.37 + dot(root.xz, vec2(0.021, 0.033)));
  float beat = sin(uTime * 1.35 + root.x * 0.11 + root.z * 0.17 + leaf.w * 6.28) * 0.6 + sin(uTime * 3.1 + leaf.w * 23.0 + position.y) * 0.18 + 0.45;
  vec3 push = vec3(0.86, -0.10, -0.22) * beat * gust * leaf.y * 0.42;
  transformed += (push * mat3(instanceMatrix)) / dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz);
}
#endif
`
const VERTEX_PARS = 'attribute vec4 leaf;\nattribute vec3 shade;\nuniform float uTime;\nvarying vec4 vLeaf;\nvarying vec3 vShade;\nvarying vec2 vLeafUv;\nvarying vec3 vLocal;'
const CUT = /* glsl */ `
uniform sampler2D tLeaves;
varying vec4 vLeaf;
varying vec3 vShade;
varying vec2 vLeafUv;
varying vec3 vLocal;
vec4 leafTexel() {
  vec4 t = texture2D(tLeaves, vLeafUv);
  vec2 w = fwidth(vLeafUv) * 1024.0;
  t.a *= 1.0 + 0.28 * max(0.0, log2(max(w.x, w.y))); // keep crowns full as mipmaps thin the leaves
  return t;
}
`

export function createPlantMaterials() {
  const time: IUniform<number> = { value: 0 }, tLeaves = { value: leafAtlas() }
  const vertex = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, { uTime: time, tLeaves, tNoise: NOISE_MAP })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvLeaf = leaf; vShade = shade; vLeafUv = uv; vLocal = position;\n${WIND}`)
  }
  const material = new MeshLambertMaterial({
    side: DoubleSide, alphaTest: 0.45, alphaToCoverage: true,
    // Coverage needs the alpha, the canvas must not get it: the page would shine through every leaf edge.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: ZeroFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  material.onBeforeCompile = (shader) => {
    vertex(shader)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${NOISE}\n${CUT}`)
      .replace('#include <map_fragment>', /* glsl */ `
        bool isLeaf = vLeaf.x > 0.5;
        if (isLeaf) { vec4 t = leafTexel(); diffuseColor = vec4(t.rgb * vShade * 1.25, t.a); }
        else diffuseColor.rgb = vShade * (0.55 + 0.75 * (vShade.r > 0.25 ? noise(vec2(vLocal.x + vLocal.z, vLocal.y * 5.0) * 3.0) : noise(vec2((vLocal.x - vLocal.z) * 14.0, vLocal.y * 1.6))));
        diffuseColor.rgb *= mix(0.42, 1.0, vLeaf.z);`)
      .replace('#include <normal_fragment_begin>', ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')) // cards are lit by the crown, not by their own facing
      .replace('#include <lights_fragment_begin>', /* glsl */ `#include <lights_fragment_begin>
        if (isLeaf) { // sunlight through the leaves, brightest when looking towards the sun
          float through = pow(max(dot(normalize(vFogRay), SUN_DIR), 0.0), 3.0), wrap = max(0.0, 0.45 - dot(normal, directLight.direction)) * 0.5;
          reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(1.05, 1.0, 0.45) * (through * 0.5 + wrap * 0.28) * RECIPROCAL_PI * 2.2;
        }`)
  }
  material.customProgramCacheKey = () => 'plants'
  const depth = new MeshDepthMaterial({ side: DoubleSide })
  depth.onBeforeCompile = (shader) => {
    vertex(shader)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${CUT}`)
      .replace('#include <map_fragment>', 'if (vLeaf.x > 0.5 && leafTexel().a < 0.45) discard;')
  }
  depth.customProgramCacheKey = () => 'plants-depth'
  return { material, depth, time }
}
