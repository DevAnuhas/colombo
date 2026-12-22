/**
 * Building kit. `shell` is the silhouette every tile always shows: walls, pitched roofs, parapets, plant rooms.
 * `relief` is what you only notice up close: ledges, hoods, balconies, awnings, signs, air conditioners, tanks.
 */
import { EDGE, GRAMMAR, ROOF, SIGNS, SKIN, STREET, STYLE, storeys } from './styles'
import { frame, MeshBuilder, type Frame, type Rgb, type Vec3 } from './MeshBuilder'

export interface Solid {
  /** Open rings in metres from the tile centre, as x, z pairs. The first is the outline, the rest are courtyards. */
  rings: Float64Array[]
  edges: Uint8Array[]
  cap: Uint16Array
  base: number
  top: number
  wall: Rgb
  roof: Rgb
  style: number
  seed: number
  roofKind: number
}

/** Repeatable random numbers for one building. */
function dice(seed: number, salt: number) {
  let s = (seed * 7919 + salt * 104729 + 1) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const salt = (s: Solid) => Math.round(s.rings[0][0] * 7 + s.rings[0][1] * 13)
const shade = (c: Rgb, k: number): Rgb => c.map((v) => Math.min(255, Math.round(v * k))) as Rgb
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb

function area(r: Float64Array) {
  let s = 0
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length
    s += r[i] * r[j + 1] - r[j] * r[i + 1]
  }
  return s / 2
}

/** Ring moved inwards by d (outwards when negative), mitred at the corners. */
function inset(r: Float64Array, d: number) {
  const n = r.length / 2, out = new Float64Array(r.length)
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n
    const a = frame(r[p * 2], r[p * 2 + 1], r[i * 2], r[i * 2 + 1]), b = frame(r[i * 2], r[i * 2 + 1], r[q * 2], r[q * 2 + 1])
    const k = d / Math.max(0.35, 1 + a.nx * b.nx + a.nz * b.nz)
    out[i * 2] = r[i * 2] - (a.nx + b.nx) * k
    out[i * 2 + 1] = r[i * 2 + 1] - (a.nz + b.nz) * k
  }
  return out
}

function inside(r: Float64Array, x: number, z: number) {
  let hit = false
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) hit = !hit
  return hit
}

function* sides(s: Solid): Generator<{ f: Frame; flag: number }> {
  for (let k = 0; k < s.rings.length; k++) {
    const r = s.rings[k], n = r.length / 2
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      yield { f: frame(r[i * 2], r[i * 2 + 1], r[j * 2], r[j * 2 + 1]), flag: s.edges[k][i] }
    }
  }
}

const PARAPET: Record<number, number> = { [STYLE.colonial]: 1.15, [STYLE.shop]: 0.85, [STYLE.shed]: 0.35, [STYLE.brick]: 1.4 }

export function shell(m: MeshBuilder, s: Solid) {
  if (s.style === 0) return
  const { ground, floor } = storeys(s.style, s.base, s.top), size = area(s.rings[0])
  const pitched = s.roofKind === ROOF.tiled || s.roofKind === ROOF.sheeted
  const rim = s.roofKind !== ROOF.flat || size < 9 ? 0 : (PARAPET[s.style] ?? 0.9)
  m.seed = s.seed
  m.top = s.top

  if (s.roofKind === ROOF.bare && s.base > 1) return canopy(m, s)
  for (const { f, flag } of sides(s)) {
    if (f.length < 0.05) continue
    const y0 = s.base, y1 = s.top + rim, P = MeshBuilder.at
    m.paint(s.wall, flag & EDGE.party || s.style === STYLE.stall ? SKIN.blank : s.style + (flag & EDGE.street ? STREET : 0), ground, floor)
    m.quad([P(f, 0, y0, 0), P(f, f.length, y0, 0), P(f, f.length, y1, 0), P(f, 0, y1, 0)], [f.nx, 0, f.nz],
      [[0, f.length], [f.length, f.length], [f.length, f.length], [0, f.length]])
  }
  if (s.base > 0.5) {
    m.paint(shade(s.wall, 0.8), SKIN.concrete)
    lid(m, s, s.base, -1)
  }
  if (pitched) return pitch(m, s)

  m.paint(s.roof, SKIN.slab)
  lid(m, s, s.top, 1)
  if (rim) for (const r of s.rings) {
    const inner = inset(r, 0.24), n = r.length / 2
    if (area(inner) * area(r) <= 0) continue
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, y = s.top + rim
      const a: Vec3 = [r[i * 2], y, r[i * 2 + 1]], b: Vec3 = [r[j * 2], y, r[j * 2 + 1]]
      const c: Vec3 = [inner[j * 2], y, inner[j * 2 + 1]], d: Vec3 = [inner[i * 2], y, inner[i * 2 + 1]]
      m.paint(mix(s.wall, [205, 202, 194], 0.4), SKIN.concrete).quad([a, b, c, d], [0, 1, 0])
      const f = frame(a[0], a[2], b[0], b[2])
      m.paint(shade(s.wall, 0.86), SKIN.blank).quad([d, c, [c[0], s.top, c[2]], [d[0], s.top, d[2]]], [-f.nx, 0, -f.nz])
    }
  }
  plant(m, s, size)
}

function lid(m: MeshBuilder, s: Solid, y: number, dir: 1 | -1) {
  const at: number[] = []
  for (const r of s.rings) for (let i = 0; i < r.length; i += 2) at.push(m.vert(r[i], y, r[i + 1], [0, dir, 0], 0, 0))
  for (let i = 0; i < s.cap.length; i += 3) {
    const [a, b, c] = [at[s.cap[i]], at[s.cap[i + 1]], at[s.cap[i + 2]]]
    if (dir > 0) m.tri(a, b, c)
    else m.tri(a, c, b)
  }
}

/** Open roofs on posts: petrol stations, station platforms, forecourts. */
function canopy(m: MeshBuilder, s: Solid) {
  m.paint(s.roof, SKIN.sheet)
  lid(m, s, s.top, 1)
  m.paint([214, 212, 206], SKIN.concrete)
  lid(m, s, s.base, -1)
  for (const { f } of sides(s)) {
    const P = MeshBuilder.at
    m.quad([P(f, 0, s.base, 0), P(f, f.length, s.base, 0), P(f, f.length, s.top, 0), P(f, 0, s.top, 0)], [f.nx, 0, f.nz])
    for (let u = 0.6; u < f.length - 0.3; u += 6) m.box(f, u, u + 0.24, 0, s.base, -0.7, -0.46, 'tb')
  }
}

function pitch(m: MeshBuilder, s: Solid) {
  const r = s.rings[0], side = (i: number) => Math.hypot(r[((i + 1) % 4) * 2] - r[i * 2], r[((i + 1) % 4) * 2 + 1] - r[i * 2 + 1])
  const first = side(0) + side(2) >= side(1) + side(3) ? 0 : 1 // the ridge runs along the longer pair
  const half = (side(first + 1) + side((first + 3) % 4)) / 4, long = (side(first) + side(first + 2)) / 2
  const tiled = s.roofKind === ROOF.tiled
  const slope = tiled ? 0.58 : half > 9 ? 0.2 : 0.32, rise = Math.min(half * slope, 7)
  const hipped = s.style === STYLE.colonial || (tiled && s.seed % 5 < 3), cut = hipped ? Math.min(half * 0.95, long * 0.42) : 0
  const eave = Math.min(0.55, half * 0.3), low = s.top - (eave * rise) / half
  const o = inset(r, -eave), p = (i: number): [number, number] => [o[((first + i) % 4) * 2], o[((first + i) % 4) * 2 + 1]]
  const [A, B, C, D] = [p(0), p(1), p(2), p(3)] // AB and CD carry the slopes, BC and DA the ends
  const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const e0 = mid(D, A), e1 = mid(B, C), run = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]), k = (cut + eave * (hipped ? 1 : 0)) / run
  const top = s.top + rise
  const R0: Vec3 = [e0[0] + (e1[0] - e0[0]) * k, top, e0[1] + (e1[1] - e0[1]) * k]
  const R1: Vec3 = [e1[0] + (e0[0] - e1[0]) * k, top, e1[1] + (e0[1] - e1[1]) * k]
  const at = (q: [number, number], y = low): Vec3 => [q[0], y, q[1]]
  const slopeLength = Math.hypot(half + eave, rise + s.top - low)

  const face = (a: [number, number], b: [number, number], c: Vec3, d?: Vec3) => {
    const f = frame(a[0], a[1], b[0], b[1]), away = d ? half + eave : cut + eave
    const l = Math.hypot(away, top - low), n: Vec3 = [(f.nx * (top - low)) / l, away / l, (f.nz * (top - low)) / l]
    const u = (v: Vec3) => (v[0] - a[0]) * f.tx + (v[2] - a[1]) * f.tz + 1
    m.paint(s.roof, tiled ? SKIN.tile : SKIN.sheet)
    if (d) m.quad([at(a), at(b), c, d], n, [[1, 0], [f.length + 1, 0], [u(c), slopeLength], [u(d), slopeLength]])
    else m.triangle([at(a), at(b), c], n, [[1, 0], [f.length + 1, 0], [u(c), slopeLength]])
    // Fascia, and a ceiling under the overhang for the view from the street.
    m.paint(shade(s.wall, 0.75), SKIN.concrete)
    m.quad([at(a), at(b), at(b, low - 0.16), at(a, low - 0.16)], [f.nx, 0, f.nz])
    const back = (q: [number, number]): Vec3 => [q[0] - f.nx * eave * 1.1, low - 0.16, q[1] - f.nz * eave * 1.1]
    m.quad([at(a, low - 0.16), at(b, low - 0.16), back(b), back(a)], [0, -1, 0])
  }
  face(A, B, R1, R0)
  face(C, D, R0, R1)
  if (hipped) {
    face(B, C, R1)
    face(D, A, R0)
  } else for (const [i, end] of [[first + 1, R1], [first + 3, R0]] as const) {
    // Gable: carry the wall up to the ridge.
    const a = i % 4, b = (i + 1) % 4, f = frame(r[a * 2], r[a * 2 + 1], r[b * 2], r[b * 2 + 1])
    m.paint(s.wall, SKIN.blank)
    m.triangle([[r[a * 2], s.top - 0.02, r[a * 2 + 1]], [r[b * 2], s.top - 0.02, r[b * 2 + 1]],
      [end[0] - f.nx * eave, top - 0.05, end[2] - f.nz * eave]], [f.nx, 0, f.nz])
  }
}

/** Lift housings and plant rooms: large enough to read on the skyline, so they belong to the shell. */
function plant(m: MeshBuilder, s: Solid, size: number) {
  if (size < 90 || s.top < 9 || s.style === STYLE.shed) return
  const roll = dice(s.seed, salt(s)), r = s.rings[0]
  let long = 0, f = frame(0, 0, 1, 0), cx = 0, cz = 0
  for (const e of sides(s)) if (e.f.length > long) { long = e.f.length; f = e.f }
  for (let i = 0; i < r.length; i += 2) { cx += r[i]; cz += r[i + 1] }
  cx /= r.length / 2; cz /= r.length / 2
  const span = Math.sqrt(size), w = Math.min(9, span * (0.24 + 0.14 * roll())), d = Math.min(7, span * (0.2 + 0.12 * roll()))
  const h = s.top > 45 ? 4.6 + roll() * 2.5 : 2.7 + roll() * 0.8
  const x = cx + (roll() - 0.5) * span * 0.24, z = cz + (roll() - 0.5) * span * 0.24
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => [x + (f.tx * i * w) / 2 + (f.nx * k * d) / 2, z + (f.tz * i * w) / 2 + (f.nz * k * d) / 2])
  if (!corners.every(([a, b]) => inside(r, a, b))) return
  const local: Frame = { ...f, x: x - (f.tx * w) / 2 - (f.nx * d) / 2, z: z - (f.tz * w) / 2 - (f.nz * d) / 2, length: w }
  m.paint(mix(s.wall, [196, 192, 184], 0.45), SKIN.blank).box(local, 0, w, s.top, s.top + h, 0, d, 'tb')
  m.paint([176, 172, 163], SKIN.concrete).box(local, -0.25, w + 0.25, s.top + h, s.top + h + 0.22, -0.25, d + 0.25, '')
  if (s.top > 60) {
    // Setback crown, then a mast on some towers.
    const c: Frame = { ...local, x: local.x - f.tx * 2 - f.nx * 1.5, z: local.z - f.tz * 2 - f.nz * 1.5 }
    m.paint([150, 156, 158], SKIN.metal).box(c, 0, w + 4, s.top, s.top + h * 0.62, 0, d + 3, 'b')
    if (roll() < 0.6) m.paint([212, 214, 214], SKIN.steel).tube(x, z, 0.22, s.top + h, s.top + h + 9 + roll() * 9, 6)
  }
}

const AWNINGS: Rgb[] = [[196, 52, 44], [36, 106, 160], [30, 128, 92], [226, 146, 32], [122, 48, 96], [226, 218, 196], [24, 74, 120], [206, 84, 40]]
const SHUTTERS: Rgb[] = [[72, 104, 92], [96, 74, 56], [64, 92, 118], [120, 132, 122]]
const TANKS: Rgb[] = [[26, 27, 30], [26, 27, 30], [44, 96, 158], [198, 190, 170]]

export function relief(m: MeshBuilder, s: Solid) {
  if (s.style === 0 || (s.roofKind === ROOF.bare && s.base > 1)) return
  const { floor, ground, count } = storeys(s.style, s.base, s.top), F = floor / 1000, G = ground / 1000
  const roll = dice(s.seed, salt(s) + 5), pick = <T>(list: T[]) => list[Math.floor(roll() * list.length)]
  const trim = mix(s.wall, [244, 240, 230], 0.62), size = area(s.rings[0]), tall = s.top > 45
  const trait = { hoods: roll(), balconies: roll(), fins: roll(), coolers: roll() }
  m.seed = s.seed
  m.top = s.top

  // A stall serves over its longest free side for certain, and over others now and then.
  const lead = s.style === STYLE.stall ? Math.max(...[...sides(s)].map(({ f, flag }) => ((flag >> 2) * 0.25 > 3 ? f.length : 0))) : 0
  for (const { f, flag } of sides(s)) {
    if (flag & EDGE.party || f.length < 2.2) continue
    const L = f.length, street = (flag & EDGE.street) !== 0, clear = (flag >> 2) * 0.25
    const bays = Math.max(1, Math.floor(L / GRAMMAR[s.style].pitch + 0.5)), w = L / bays
    const ledge = (y: number, h: number, d: number, inset = 0) => m.box(f, inset - (inset ? 0 : d), L - inset + (inset ? 0 : d), y, y + h, 0, d, 'k')
    const flat = s.roofKind === ROOF.flat

    if (s.style === STYLE.colonial || s.style === STYLE.brick) {
      m.paint(trim, SKIN.concrete)
      if (flat) { ledge(s.top - 0.28, 0.24, 0.28); ledge(s.top - 0.04, 0.2, 0.5); ledge(s.top + (PARAPET[s.style] ?? 1) - 0.05, 0.14, 0.12) }
      for (let k = 0; k < count; k++) ledge(G + k * F - 0.14, 0.22, 0.17)
      if (L > 6) for (let i = 0; i <= bays; i++) { // pilasters between the bays
        const u = Math.min(L - 0.24, Math.max(0.24, i * w))
        m.box(f, u - 0.24, u + 0.24, G, s.top - 0.3, 0, 0.11, 'ktb')
      }
      if (street && L > 6 && clear > 1) for (let i = 0; i <= bays; i++) {
        const u = Math.min(L - 0.3, Math.max(0.3, i * w))
        m.box(f, u - 0.3, u + 0.3, 0, G - 0.6, 0, 0.2, 'ktb')
        m.box(f, u - 0.38, u + 0.38, G - 0.6, G - 0.35, 0, 0.28, 'k')
      }
      for (let k = 0; k < count; k++) for (let i = 0; i < bays; i++) m.box(f, (i + 0.5) * w - 0.92, (i + 0.5) * w + 0.92, G + k * F + 0.62, G + k * F + 0.76, 0, 0.2, 'k')
    } else if (s.style === STYLE.glass) {
      m.paint(shade(s.wall, 0.5), SKIN.metal)
      const step = Math.max(1, Math.round(3 / w)), from = s.base > 2 ? s.base : G
      if (trait.fins < 0.75) for (let i = 0; i <= bays; i += step) m.box(f, i * w - 0.05, i * w + 0.05, from, s.top + 0.9, 0, 0.24, 'kb')
      if (trait.fins > 0.5) for (let k = 0; k <= count; k++) m.box(f, 0, L, G + k * F - 0.1, G + k * F + 0.06, 0, 0.16, 'ks')
      if (street && clear > 2.5 && L > 9) { // porte-cochere glass canopy
        m.paint([188, 194, 196], SKIN.metal).box(f, L * 0.3, L * 0.7, 4, 4.18, 0, Math.min(clear - 0.8, 3.4), 'k')
      }
    } else if (s.style === STYLE.ribbon) {
      m.paint(mix(s.wall, [255, 252, 244], 0.25), SKIN.concrete)
      for (let k = 0; k < count; k++) ledge(G + k * F + F * 0.76, 0.16, tall ? 0.35 : 0.55)
      if (trait.fins < 0.45) for (let i = 0; i <= bays; i++) {
        const u = Math.min(L - 0.12, Math.max(0.12, i * w))
        m.box(f, u - 0.12, u + 0.12, G, s.top, 0, tall ? 0.34 : 0.5, 'ktb')
      }
      if (street && clear > 1.6) m.box(f, 0.2, L - 0.2, G - 0.5, G - 0.2, 0, Math.min(clear - 0.5, 1.8), 'k')
    } else if (s.style === STYLE.balcony) {
      const depth = tall ? 0.95 : 1.15, solid = trait.balconies < 0.35
      for (let k = 0; k <= count; k++) {
        const y = G + k * F
        m.paint(trim, SKIN.concrete).box(f, 0.05, L - 0.05, y - 0.12, y + 0.1, 0, k === count ? 0.3 : depth, 'k')
        if (k === count) break
        if (solid) m.paint(s.wall, SKIN.blank).box(f, 0.05, L - 0.05, y + 0.1, y + 0.95, depth - 0.1, depth, tall ? 'kb' : 'b')
        else {
          m.paint([168, 196, 200], SKIN.glass).box(f, 0.05, L - 0.05, y + 0.16, y + 1.02, depth - 0.05, depth, 'kbt')
          m.paint([208, 210, 210], SKIN.steel).box(f, 0.05, L - 0.05, y + 1.02, y + 1.08, depth - 0.07, depth + 0.02, 'kb')
        }
      }
      if (L > 7) for (let i = 1; i < bays; i += 2) m.paint(s.wall, SKIN.blank).box(f, i * w - 0.1, i * w + 0.1, G, s.top, 0, depth - 0.02, 'ktb')
    } else if (s.style === STYLE.plaster || s.style === STYLE.shop) {
      if (flat) { m.paint(trim, SKIN.concrete); ledge(s.top - 0.06, 0.16, 0.3) }
      const first = s.style === STYLE.shop && street ? 0 : -1
      for (let k = first; k < count; k++) {
        const y = k < 0 ? 0 : G + k * F, storey = k < 0 ? G : F
        if (trait.hoods < 0.22 && k >= 0) { m.paint(trim, SKIN.concrete); ledge(y + storey * 0.76, 0.1, 0.6, 0.15) }
        const terrace = k >= 0 && (street || L > 7) && trait.balconies < 0.45
        for (let i = 0; i < bays; i++) {
          const c = (i + 0.5) * w
          if (terrace && i % 2 === 0) {
            m.paint(trim, SKIN.concrete).box(f, c - w * 0.46, c + w * 0.46, y - 0.1, y + 0.08, 0, 1, 'k')
            m.paint(trait.balconies < 0.2 ? s.wall : [92, 96, 98], trait.balconies < 0.2 ? SKIN.blank : SKIN.steel)
            if (trait.balconies < 0.2) m.box(f, c - w * 0.46, c + w * 0.46, y + 0.08, y + 0.95, 0.9, 1, 'b')
            else {
              for (const h of [0.35, 0.62, 0.9]) m.box(f, c - w * 0.46, c + w * 0.46, y + h, y + h + 0.05, 0.93, 0.98, 'ks')
              for (const u of [-0.44, 0, 0.44]) m.box(f, c + w * u - 0.03, c + w * u + 0.03, y + 0.08, y + 0.9, 0.93, 0.98, 'ktb')
            }
          } else if (trait.hoods > 0.22 && storey > 2.8) {
            m.paint(trait.hoods > 0.7 ? mix(s.roof, trim, 0.4) : trim, SKIN.concrete).box(f, c - 0.98, c + 0.98, y + 2.34, y + 2.42, 0, 0.55, 'k')
          }
          if (roll() < 0.05 + trait.coolers * 0.17 && w > 2.3) cooler(m, f, c + w * 0.5 - 0.42, y + (k === 0 && street ? 1.1 : 0.35) + roll() * 0.3) // above the name boards
        }
      }
      if (street) frontage(m, s, f, G, clear, roll, pick)
    } else if (s.style === STYLE.stall) {
      stall(m, s, f, clear, roll, pick, L > lead - 0.3)
    } else if (s.style === STYLE.shed && street) {
      m.paint([92, 98, 104], SKIN.metal).box(f, L * 0.36, L * 0.64, 4.2, 4.32, 0, 1.2, 'k')
    }
  }
  if (s.roofKind === ROOF.flat && size > 30) clutter(m, s, size, roll, pick)
}

/** Split-type air conditioner on brackets. */
function cooler(m: MeshBuilder, f: Frame, u: number, y: number) {
  m.paint([222, 221, 214], SKIN.condenser).box(f, u - 0.4, u + 0.4, y, y + 0.56, 0.08, 0.4, 'kst')
  m.paint([206, 205, 198], SKIN.metal).box(f, u - 0.4, u + 0.4, y, y + 0.56, 0.08, 0.4, 'kfb')
}

/** Pettah and Galle Road ground floors: name boards, canvas awnings, sheet-roofed verandahs, blade signs. */
function frontage(m: MeshBuilder, s: Solid, f: Frame, G: number, clear: number, roll: () => number, pick: <T>(l: T[]) => T) {
  const L = f.length, busy = s.style === STYLE.shop
  if (L < 3 || G < 3.2 || (!busy && roll() > 0.5)) return
  const shops = Math.max(1, Math.round(L / 4.4)), w = L / shops, verandah = busy && clear > 2.6 && roll() < 0.3
  if (verandah) {
    const d = Math.min(clear - 0.5, 2.5), P = MeshBuilder.at, y0 = G - 0.35, y1 = y0 - d * 0.24, l = Math.hypot(d, d * 0.24)
    const n: Vec3 = [(f.nx * d * 0.24) / l, d / l, (f.nz * d * 0.24) / l]
    m.paint(pick([[150, 84, 60], [118, 130, 136], [96, 118, 104]] as Rgb[]), SKIN.sheet)
    m.quad([P(f, 0, y1, d), P(f, L, y1, d), P(f, L, y0, 0), P(f, 0, y0, 0)], n, [[1, 0], [L + 1, 0], [L + 1, l], [1, l]])
    m.paint([96, 88, 78], SKIN.concrete).quad([P(f, 0, y1 - 0.04, d), P(f, L, y1 - 0.04, d), P(f, L, y0 - 0.04, 0), P(f, 0, y0 - 0.04, 0)], [-n[0], -n[1], -n[2]])
    m.paint(pick(SHUTTERS), SKIN.steel)
    for (let i = 0; i <= shops; i++) { const u = Math.min(L - 0.1, Math.max(0.1, i * w)); m.box(f, u - 0.06, u + 0.06, 0.1, y1, d - 0.2, d - 0.08, 'tb') }
  }
  for (let i = 0; i < shops; i++) {
    const u0 = i * w + 0.12, u1 = (i + 1) * w - 0.12, lift = verandah ? G + 0.1 : G - 0.98
    const id = Math.floor(roll() * SIGNS.shop)
    if (roll() < (busy ? 0.93 : 0.5)) {
      const P = MeshBuilder.at, y0 = lift, y1 = lift + 0.82, d = 0.2
      m.paint([255, 255, 255], SKIN.sign, id).quad([P(f, u0, y0, d), P(f, u1, y0, d), P(f, u1, y1, d), P(f, u0, y1, d)], [f.nx, 0, f.nz], [[10, 0], [0, 0], [0, 10], [10, 10]]) // seen from outside, a wall runs right to left
      m.paint([70, 70, 72], SKIN.metal).box(f, u0, u1, y0, y1, 0, d - 0.01, 'kf')
    }
    if (!verandah && roll() < (busy ? 0.62 : 0.35) && clear > 1) {
      const d = Math.min(clear - 0.3, 1.1 + roll() * 0.6)
      m.paint(pick(AWNINGS), SKIN.awning, roll() < 0.55 ? 1 : 0)
      awning(m, f, u0, u1, lift - 0.04, d)
    }
    if (busy && s.top > G + 3 && clear > 1.6 && roll() < 0.3) { // blade sign over the pavement
      const u = u1 - 0.1, y0 = G + 0.5, h = 1.6 + roll() * 0.9, P = MeshBuilder.at, blade = Math.floor(roll() * SIGNS.shop)
      for (const side of [-1, 1] as const) {
        const e = u + side * 0.06
        m.paint([255, 255, 255], SKIN.sign, blade, 1)
        const uv: [number, number][] = side > 0 ? [[0, 0], [10, 0], [10, 10], [0, 10]] : [[10, 0], [0, 0], [0, 10], [10, 10]]
        m.quad([P(f, e, y0, 0.25), P(f, e, y0, 0.95), P(f, e, y0 + h, 0.95), P(f, e, y0 + h, 0.25)], [f.tx * side, 0, f.tz * side], uv)
      }
      m.paint([60, 60, 62], SKIN.metal).box(f, u - 0.06, u + 0.06, y0, y0 + h, 0.25, 0.95, 's')
      m.box(f, u - 0.03, u + 0.03, y0 + h * 0.8, y0 + h * 0.8 + 0.06, 0, 0.25, 'kf')
    }
  }
}

/** Sloping canvas with a valance along the front, in whatever paint is set. */
function awning(m: MeshBuilder, f: Frame, u0: number, u1: number, y0: number, d: number, fall = 0.55) {
  const P = MeshBuilder.at, y1 = y0 - fall, l = Math.hypot(d, fall), w = u1 - u0
  const n: Vec3 = [(f.nx * fall) / l, d / l, (f.nz * fall) / l], uv: [number, number][] = [[1, 0], [1 + w, 0], [1 + w, l], [1, l]]
  m.quad([P(f, u0, y1, d), P(f, u1, y1, d), P(f, u1, y0, 0.04), P(f, u0, y0, 0.04)], n, uv)
  m.quad([P(f, u0, y1 - 0.03, d), P(f, u1, y1 - 0.03, d), P(f, u1, y0 - 0.03, 0.04), P(f, u0, y0 - 0.03, 0.04)], [-n[0], -n[1], -n[2]], uv)
  m.quad([P(f, u0, y1 - 0.24, d), P(f, u1, y1 - 0.24, d), P(f, u1, y1, d), P(f, u0, y1, d)], [f.nx, 0, f.nz], uv)
  m.quad([P(f, u0, y1 - 0.24, d - 0.02), P(f, u1, y1 - 0.24, d - 0.02), P(f, u1, y1, d - 0.02), P(f, u0, y1, d - 0.02)], [-f.nx, 0, -f.nz], uv)
}

const BANDS: Rgb[] = [[242, 236, 220], [214, 58, 46], [28, 92, 140], [240, 178, 44], [34, 124, 84]]
const FOOD: Rgb[] = [[226, 132, 36], [240, 196, 60], [196, 60, 36], [120, 168, 60], [238, 226, 200], [150, 84, 40]]

/** Food stall: a painted hut that opens up over a counter, under an awning, with its name along the eaves. */
function stall(m: MeshBuilder, s: Solid, f: Frame, clear: number, roll: () => number, pick: <T>(l: T[]) => T, lead: boolean) {
  const L = f.length, P = MeshBuilder.at, out: Vec3 = [f.nx, 0, f.nz], open = clear > 1.4 && L > 3 && (lead || roll() < 0.35)
  m.paint(pick(BANDS), SKIN.blank).quad([P(f, 0, 0, 0.03), P(f, L, 0, 0.03), P(f, L, 0.86, 0.03), P(f, 0, 0.86, 0.03)], out, [[0, L], [L, L], [L, L], [0, L]])
  if (!open) {
    if (L > 3 && roll() < 0.6) { const u = L * (0.25 + roll() * 0.3); m.paint([255, 255, 255], SKIN.sign, SIGNS.shop + Math.floor(roll() * SIGNS.stall)).quad([P(f, u, 1.25, 0.04), P(f, u + 1.8, 1.25, 0.04), P(f, u + 1.8, 1.7, 0.04), P(f, u, 1.7, 0.04)], out, [[10, 0], [0, 0], [0, 10], [10, 10]]) }
    return
  }
  const hatches = Math.max(1, Math.round(L / 4.6)), w = L / hatches, eaves = s.top - 0.42, canvas = roll() < 0.72, d = Math.min(clear - 0.4, canvas ? 1.35 + roll() * 0.5 : 2.1), colour = pick(AWNINGS), striped = roll() < 0.6 ? 1 : 0
  for (let i = 0; i < hatches; i++) {
    const u0 = i * w + 0.35, u1 = (i + 1) * w - 0.35
    m.paint([60, 48, 40], SKIN.dark).quad([P(f, u0, 1, 0.03), P(f, u1, 1, 0.03), P(f, u1, 2.3, 0.03), P(f, u0, 2.3, 0.03)], out)
    m.paint([176, 142, 98], SKIN.concrete).box(f, u0 - 0.1, u1 + 0.1, 0.92, 1, 0, 0.5, 'k')
    // Trays, jars and a gas ring on the counter, bunches of king coconuts hanging above it.
    for (let u = u0 + 0.15; u < u1 - 0.3; u += 0.42 + roll() * 0.35) m.paint(pick(FOOD), SKIN.blank).box(f, u, u + 0.2 + roll() * 0.14, 1, 1.1 + roll() * 0.26, 0.12, 0.4, 'kb')
    if (roll() < 0.55) for (let u = u0 + 0.3; u < u1 - 0.2; u += 0.5) m.paint([222, 140, 30], SKIN.blank).box(f, u, u + 0.24, 1.86, 2.14, 0.08, 0.3, 'k')
    for (const u of [u0 - 0.08, u1]) m.paint([232, 230, 222], SKIN.blank).box(f, u, u + 0.08, 1, 2.36, 0, 0.07, 'k')
    const id = SIGNS.shop + Math.floor(roll() * SIGNS.stall), b0 = Math.max(u0, (u0 + u1) / 2 - 1.2), b1 = Math.min(u1, (u0 + u1) / 2 + 1.2)
    m.paint([255, 255, 255], SKIN.sign, id).quad([P(f, b0, eaves - 0.54, 0.16), P(f, b1, eaves - 0.54, 0.16), P(f, b1, eaves + 0.06, 0.16), P(f, b0, eaves + 0.06, 0.16)], out, [[10, 0], [0, 0], [0, 10], [10, 10]])
    m.paint([70, 70, 72], SKIN.metal).box(f, b0, b1, eaves - 0.54, eaves + 0.06, 0, 0.15, 'kf')
  }
  if (canvas) { m.paint(colour, SKIN.awning, striped); awning(m, f, 0.12, L - 0.12, eaves - 0.56, d, 0.42) }
  else { // corrugated lean-to on poles
    const y0 = eaves - 0.56, y1 = y0 - 0.36, l = Math.hypot(d, 0.36), n: Vec3 = [(f.nx * 0.36) / l, d / l, (f.nz * 0.36) / l]
    m.paint(mix(s.roof, [170, 176, 178], 0.5), SKIN.sheet).quad([P(f, 0, y1, d), P(f, L, y1, d), P(f, L, y0, 0), P(f, 0, y0, 0)], n, [[1, 0], [L + 1, 0], [L + 1, l], [1, l]])
    m.quad([P(f, 0, y1 - 0.03, d), P(f, L, y1 - 0.03, d), P(f, L, y0 - 0.03, 0), P(f, 0, y0 - 0.03, 0)], [-n[0], -n[1], -n[2]], [[1, 0], [L + 1, 0], [L + 1, l], [1, l]])
    m.paint([210, 206, 196], SKIN.steel)
    for (let i = 0; i <= hatches; i++) { const u = Math.min(L - 0.1, Math.max(0.1, i * w)); m.box(f, u - 0.035, u + 0.035, 0, y1, d - 0.12, d - 0.05, 'tb') }
  }
}

/** Water tanks on stands, rows of condensers, dishes and vents. */
function clutter(m: MeshBuilder, s: Solid, size: number, roll: () => number, pick: <T>(l: T[]) => T) {
  const r = inset(s.rings[0], 0.9), y = s.top, f = frame(s.rings[0][0], s.rings[0][1], s.rings[0][2], s.rings[0][3])
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity
  for (let i = 0; i < r.length; i += 2) { x0 = Math.min(x0, r[i]); x1 = Math.max(x1, r[i]); z0 = Math.min(z0, r[i + 1]); z1 = Math.max(z1, r[i + 1]) }
  const spot = () => {
    for (let k = 0; k < 6; k++) {
      const x = x0 + roll() * (x1 - x0), z = z0 + roll() * (z1 - z0)
      if (inside(r, x, z) && s.rings.slice(1).every((h) => !inside(h, x, z))) return [x, z]
    }
    return null
  }
  const at = (p: number[]): Frame => ({ ...f, x: p[0], z: p[1] })
  const home = s.style === STYLE.plaster || s.style === STYLE.shop || s.style === STYLE.colonial || s.style === STYLE.balcony
  if (home) for (let k = 0; k < 1 + Math.min(3, size / 160) && roll() < 0.85; k++) {
    const p = spot()
    if (!p) continue
    const rad = 0.5 + roll() * 0.25
    m.paint([150, 146, 138], SKIN.concrete).box(at([p[0] - f.tx * rad - f.nx * rad, p[1] - f.tz * rad - f.nz * rad]), 0, rad * 2, y, y + 0.9, 0, rad * 2, 'b')
    m.paint(pick(TANKS), SKIN.metal).tube(p[0], p[1], rad, y + 0.9, y + 2.2, 10)
    m.tube(p[0], p[1], rad * 0.45, y + 2.2, y + 2.34, 8)
  }
  const rows = home ? (size > 120 ? 1 : 0) : 1 + Math.floor(Math.min(4, size / 260))
  for (let k = 0; k < rows; k++) {
    const p = spot()
    if (!p) continue
    for (let i = 0; i < 2 + roll() * 4; i++) {
      const q = [p[0] + f.tx * i * 1.5, p[1] + f.tz * i * 1.5]
      if (!inside(r, q[0], q[1])) break
      m.paint([204, 205, 200], SKIN.metal).box(at(q), 0, 1.1, y + 0.15, y + 1.25, 0, 0.9, 'kb')
      m.paint([46, 48, 50], SKIN.dark).tube(q[0] + f.tx * 0.55 + f.nx * 0.45, q[1] + f.tz * 0.55 + f.nz * 0.45, 0.36, y + 1.25, y + 1.34, 8)
    }
  }
  if (roll() < 0.4) {
    const p = spot()
    if (p) m.paint([200, 200, 196], SKIN.steel).tube(p[0], p[1], 0.05, y, y + 2.6 + roll() * 2, 5)
  }
}
