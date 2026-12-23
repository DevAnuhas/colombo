/**
 * Paints the tiled surface library: albedo, normal, roughness and cavity for every ground and wall material.
 * Each layer is a height function plus a colour ramp; normals come from the height, so light and paint agree.
 */
import { LAYERS, SIZE as N, type Layer } from './layers'

/** Hash of a lattice point, wrapped so every pattern repeats at the tile edge. */
const hash = (x: number, y: number, s: number) => {
  let h = Math.imul(x + 1, 374761393) + Math.imul(y + 1, 668265263) + Math.imul(s + 1, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** Value noise with `p` cells across the tile. u and v are 0..1. */
function noise(u: number, v: number, p: number, s: number, py = p) {
  const x = u * p, y = v * py, i = Math.floor(x), j = Math.floor(y)
  let f = x - i, g = y - j
  f = f * f * (3 - 2 * f)
  g = g * g * (3 - 2 * g)
  const i0 = ((i % p) + p) % p, j0 = ((j % py) + py) % py, i1 = (i0 + 1) % p, j1 = (j0 + 1) % py
  const a = hash(i0, j0, s), b = hash(i1, j0, s), c = hash(i0, j1, s), d = hash(i1, j1, s)
  return a + (b - a) * f + (c - a) * g + (a - b - c + d) * f * g
}
function fbm(u: number, v: number, p: number, s: number, octaves = 4) {
  let sum = 0, amp = 0.5, total = 0
  for (let k = 0; k < octaves; k++) {
    sum += noise(u, v, p << k, s + k * 17) * amp
    total += amp
    amp *= 0.5
  }
  return sum / total
}
/** Distance to the nearest and second nearest feature point, in cells, and the id of the nearest. */
function worley(u: number, v: number, p: number, s: number): [number, number, number] {
  const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y)
  let a = 9, b = 9, id = 0
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const ci = (((i + di) % p) + p) % p, cj = (((j + dj) % p) + p) % p
    const d = Math.hypot(i + di + hash(ci, cj, s) - x, j + dj + hash(ci, cj, s + 1) - y)
    if (d < a) { b = a; a = d; id = hash(ci, cj, s + 2) }
    else if (d < b) b = d
  }
  return [a, b, id]
}
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
type C3 = [number, number, number]
const mix = (a: C3, b: C3, t: number): C3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const mul = (a: C3, k: number): C3 => [a[0] * k, a[1] * k, a[2] * k]

/** sRGB colour 0..255, height 0..1, roughness 0..1. */
type Texel = { c: C3; h: number; r: number }
interface Recipe { relief: number; at(u: number, v: number): Texel }

/** Running-bond blocks: position inside the block, distance to the joint and a block id. */
function bond(u: number, v: number, cols: number, rows: number, shift = 0.5) {
  const y = v * rows, j = Math.floor(y), x = u * cols + (j % 2 ? shift : 0), i = Math.floor(x)
  const fx = x - i, fy = y - j
  return { edge: Math.min(Math.min(fx, 1 - fx) / cols, Math.min(fy, 1 - fy) / rows), id: hash(((i % cols) + cols) % cols, j % rows, 91), fx, fy }
}

const RECIPES: Record<Layer, Recipe> = {
  // 4 m of old asphalt: exposed chips, hairline cracks, tar lines.
  asphalt: { relief: 5, at(u, v) {
    const chips = noise(u, v, 256, 1), mid = fbm(u, v, 24, 2), broad = fbm(u, v, 4, 3)
    // Cracks wander along a level line of soft noise and fade in and out.
    const crack = (1 - step(0.001, 0.007, Math.abs(fbm(u, v, 3, 4, 6) - 0.5))) * step(0.56, 0.72, fbm(u, v, 4, 11))
    const pale = chips > 0.86 ? 1 : 0
    const c = mix([82, 80, 79], [112, 108, 103], broad * 0.7 + mid * 0.3)
    return { c: mul(mix(c, [152, 147, 138], pale * 0.45), (0.86 + chips * 0.26) * (1 - crack * 0.3)), h: chips * 0.35 + mid * 0.3 - crack * 0.35, r: 0.86 - pale * 0.2 + crack * 0.1 }
  } },
  // 3 m of interlocking concrete pavers.
  paving: { relief: 5, at(u, v) {
    const b = bond(u, v, 8, 16), joint = 1 - step(0.0012, 0.0045, b.edge), grit = noise(u, v, 200, 21), stain = fbm(u, v, 5, 22)
    const tone = 0.82 + b.id * 0.26
    const c = mix([172, 164, 152], [186, 150, 126], b.id > 0.72 ? 0.55 : 0)
    return { c: mul(mix(c, [84, 80, 72], joint * 0.85), tone * (0.8 + stain * 0.32) * (0.94 + grit * 0.12)), h: (1 - joint) * 0.8 + grit * 0.12 + b.id * 0.12, r: 0.82 + joint * 0.14 - stain * 0.1 }
  } },
  // 4 m of tropical turf: overlapping blades with thatch showing between.
  grass: { relief: 7, at(u, v) {
    const lean = noise(u, v, 12, 31) * 0.02
    const blades = Math.max(noise(u + lean, v, 170, 32, 58), noise(u - lean, v + 0.3, 150, 33, 64)), fine = noise(u, v, 256, 34)
    const clump = fbm(u, v, 10, 35), dry = step(0.56, 0.8, fbm(u, v, 6, 36))
    const c = mix(mix([48, 72, 24], [104, 134, 48], blades), [150, 146, 76], step(0.8, 1, blades) * 0.5 + dry * 0.35)
    return { c: mul(c, 0.6 + clump * 0.42 + fine * 0.22), h: blades * 0.75 + clump * 0.35, r: 0.86 - blades * 0.14 }
  } },
  // 5 m of beach: wind ripples, footprints, shell grit.
  sand: { relief: 4, at(u, v) {
    const warp = fbm(u, v, 4, 41) * 0.55, ripple = 0.5 + 0.5 * Math.sin((v * 22 + warp * 7) * Math.PI * 2), grain = noise(u, v, 256, 42)
    const dent = step(0.55, 0.8, fbm(u, v, 14, 43)), c = mix([204, 176, 128], [232, 210, 166], ripple * 0.35 + grain * 0.4 + 0.2)
    return { c: mul(c, 0.9 + 0.12 * grain - dent * 0.12), h: ripple * 0.35 + grain * 0.14 - dent * 0.5, r: 0.94 }
  } },
  // 6 m of yard: compacted laterite, gravel, weeds.
  earth: { relief: 5, at(u, v) {
    const broad = fbm(u, v, 5, 51), [d, , id] = worley(u, v, 72, 52), stone = 1 - step(0.2, 0.42, d), weed = step(0.58, 0.72, fbm(u, v, 9, 53)), fine = noise(u, v, 220, 54)
    const c = mix(mix([148, 122, 92], [176, 156, 126], broad), [120, 124, 70], weed * 0.62)
    return { c: mul(mix(c, mul([168, 160, 148], 0.7 + id * 0.5), stone * 0.4), 0.86 + fine * 0.22), h: broad * 0.4 + stone * 0.45 + weed * fine * 0.5, r: 0.94 }
  } },
  // Walls are near white here and take their paint from the building.
  plaster: { relief: 1.3, at(u, v) {
    const trowel = fbm(u, v, 14, 61, 3), blotch = fbm(u, v, 3, 62), fine = noise(u, v, 256, 63), run = fbm(u, v, 40, 64, 2) * fbm(u, v, 6, 65)
    const k = 0.90 + blotch * 0.14 + (trowel - 0.5) * 0.07 - run * 0.1
    return { c: [236 * k, 233 * k, 226 * k], h: trowel * 0.5 + fine * 0.2, r: 0.88 }
  } },
  concrete: { relief: 3, at(u, v) {
    const cloud = fbm(u, v, 4, 71), pore = noise(u, v, 128, 72), board = Math.abs(((v * 6) % 1) - 0.5) * 2, seam = step(0.965, 1, board), stain = fbm(u, v, 20, 73, 2)
    const k = 0.86 + cloud * 0.17 - (pore > 0.9 ? 0.1 : 0) - seam * 0.1 - (stain - 0.5) * 0.1
    return { c: [232 * k, 229 * k, 222 * k], h: cloud * 0.3 - (pore > 0.9 ? 0.5 : 0) - seam * 0.5 + stain * 0.15, r: 0.84 }
  } },
  // 3 m of coursed rubble for embankments and sea walls.
  stone: { relief: 9, at(u, v) {
    const w = 0.012 * (noise(u, v, 16, 81) - 0.5), b = bond(u + w, v + w, 6, 9, 0.38), joint = 1 - step(0.002, 0.012, b.edge), face = fbm(u, v, 24, 82), broad = fbm(u, v, 4, 83)
    const c = mix(mix([168, 156, 136], [132, 126, 116], b.id), [92, 98, 82], step(0.5, 0.75, broad) * 0.35)
    return { c: mul(mix(c, [96, 90, 80], joint * 0.7), 0.76 + face * 0.42), h: (1 - joint) * (0.6 + b.id * 0.3) + face * 0.3, r: 0.88 }
  } },
  // 2 m of half-round clay tile: rows overlap down the slope (v).
  tile: { relief: 12, at(u, v) {
    const row = v * 7, j = Math.floor(row), fy = row - j, col = u * 11 + (j % 2 ? 0.5 : 0), i = Math.floor(col), fx = col - i, id = hash(i % 11, j, 95)
    const round = Math.sin(fx * Math.PI), lip = step(0, 0.1, fy), age = fbm(u, v, 6, 96), k = (0.62 + round * 0.3) * (0.62 + lip * 0.38) * (0.76 + id * 0.34) * (0.76 + age * 0.4)
    return { c: [238 * k, 232 * k, 226 * k], h: round * 0.6 + (1 - fy) * 0.4, r: 0.8 }
  } },
  // 2 m of corrugated sheet with lapped joints and rust runs.
  sheet: { relief: 7, at(u, v) {
    const wave = 0.5 + 0.5 * Math.cos(u * 22 * Math.PI * 2), lap = step(0.94, 1, (v * 2) % 1), rust = step(0.55, 0.8, fbm(u, v, 5, 101)) * noise(u, v, 60, 102, 6)
    const k = 0.66 + wave * 0.26 - lap * 0.24
    return { c: mix([236 * k, 238 * k, 240 * k], [150, 92, 58], rust * 0.7), h: wave * 0.8 + lap * 0.2, r: 0.52 + rust * 0.4 }
  } },
  gravel: { relief: 9, at(u, v) {
    const [d, e, id] = worley(u, v, 48, 111), gap = 1 - step(0.02, 0.2, e - d), k = 0.62 + id * 0.55
    return { c: mul(mix([142, 128, 112], [104, 98, 92], id), k * (1 - gap * 0.6)), h: (1 - gap) * (0.5 + 0.5 * id) - d * 0.3, r: 0.95 }
  } },
  brick: { relief: 7, at(u, v) {
    const b = bond(u, v, 8, 26), joint = 1 - step(0.0016, 0.005, b.edge), face = fbm(u, v, 40, 121, 2), k = 0.72 + b.id * 0.3 + face * 0.14
    return { c: mix([236 * k, 232 * k, 228 * k], [214, 206, 192], joint * 0.75), h: (1 - joint) * 0.8 + face * 0.2, r: 0.86 }
  } },
}

self.onmessage = () => {
  const albedo = new Uint8Array(N * N * 4 * LAYERS.length), normal = new Uint8Array(N * N * 4 * LAYERS.length), height = new Float32Array(N * N)
  LAYERS.forEach((name, layer) => {
    const { at, relief } = RECIPES[name], o = layer * N * N * 4
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const { c, h, r } = at((i + 0.5) / N, (j + 0.5) / N), k = j * N + i
      height[k] = h
      albedo[o + k * 4] = c[0] < 0 ? 0 : c[0] > 255 ? 255 : c[0]
      albedo[o + k * 4 + 1] = c[1] < 0 ? 0 : c[1] > 255 ? 255 : c[1]
      albedo[o + k * 4 + 2] = c[2] < 0 ? 0 : c[2] > 255 ? 255 : c[2]
      normal[o + k * 4 + 2] = r * 255
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, H = (x: number, y: number) => height[(((y % N) + N) % N) * N + (((x % N) + N) % N)]
      const dx = (H(i + 1, j) - H(i - 1, j)) * relief * 0.5, dy = (H(i, j + 1) - H(i, j - 1)) * relief * 0.5, l = Math.hypot(dx, dy, 1)
      normal[o + k * 4] = (-dx / l) * 127 + 128
      normal[o + k * 4 + 1] = (-dy / l) * 127 + 128
      // Cavity: how far the texel sits below its surroundings.
      const around = (H(i + 5, j) + H(i - 5, j) + H(i, j + 5) + H(i, j - 5)) / 4
      normal[o + k * 4 + 3] = Math.max(0, Math.min(1, 1 - (around - height[k]) * 0.9)) * 255
      albedo[o + k * 4 + 3] = Math.max(0, Math.min(1, height[k])) * 255
    }
  })
  self.postMessage({ albedo, normal }, { transfer: [albedo.buffer, normal.buffer] })
}
