/** Skyline buildings that a facade, a crown and a few proportions are enough to recognise. */
import { edge, facing, grow, lerp, middle, rect, scaled, type Cladding, type Ring, type Site, type Vec3 } from './site'
import { MeshBuilder } from '../../kit/MeshBuilder'

interface Plan {
  top: number
  wall: Cladding
  base?: { top: number; wall: Cladding; out?: number; roof?: string }
  /** Upright strips of another facade on every front longer than `over`: share of the front they cover and how far they stand out. */
  strips?: { over?: number; under?: number; at: [from: number, to: number][]; d: number; wall: Cladding; rise?: number; edge?: string }[]
  fins?: [pitch: number, width: number, depth: number, color: string][]
  /** Belts around the tower: metres between them, height, depth, colour. */
  bands?: [every: number, height: number, out: number, color: string][]
  /** Parapet height and colour, and the plant room on the roof. */
  rim?: [height: number, color: string]
  plant?: [share: number, height: number, wall: Cladding]
}

function tower(s: Site, ring: Ring, p: Plan) {
  const y0 = p.base?.top ?? 0
  if (p.base) {
    const foot = grow(ring, p.base.out ?? 0)
    s.walls([[0, foot], [Math.min(5, y0), foot]], { look: 'shops', color: p.base.wall.color, floor: 5 })
    if (y0 > 5) s.walls([[5, foot], [y0, foot]], p.base.wall)
    s.lid(foot, y0, p.base.roof ?? '#a9a69c').hoop(foot, 0.3, 0.3, y0 - 0.4, y0 + 1, p.base.wall.color, 'concrete', true)
  }
  s.walls([[y0, ring], [p.top, ring]], p.wall).lid(ring, p.top, '#a5a39b')
  for (const { over = 9, under = 999, at, d, wall, rise = 0, edge: trim } of p.strips ?? []) ring.forEach((_, i) => {
    const f = edge(ring, i)
    if (f.length > over && f.length < under) for (const [a, b] of at) s.panel(f, f.length * a, f.length * b, y0, p.top + rise, -0.4, d, wall, trim)
  })
  for (const [pitch, w, d, color] of p.fins ?? []) s.fins(ring, pitch, w, d, y0, p.top + (p.rim?.[0] ?? 0), color)
  for (const [every, h, out, color] of p.bands ?? []) for (let y = y0 + every; y < p.top - 1; y += every) s.hoop(ring, out, 0.1, y - h, y, color)
  const [rim, color] = p.rim ?? [1.2, p.wall.color]
  if (rim) s.hoop(ring, 0.25, 0.35, p.top - 0.4, p.top + rim, color, 'concrete', true)
  const [share, height, wall] = p.plant ?? [0.45, 5, { color: p.wall.color }]
  if (height) s.mass(scaled(ring, share), p.top, p.top + height, wall, { rim: 0 })
}

/** Sloping top: walls that rise from one side of the roof to the other, `rise` metres over the direction x, z. */
function slanted(s: Site, ring: Ring, y: number, rise: number, x: number, z: number, wall: Cladding, roof = '#9b9d9c') {
  const [cx, cz] = middle(ring), l = Math.hypot(x, z), reach = Math.max(...ring.map((p) => Math.abs((p[0] - cx) * x + (p[1] - cz) * z) / l)), at = (a: number, b: number) => y + rise * (0.5 + ((a - cx) * x + (b - cz) * z) / l / reach / 2)
  ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], f = edge(ring, i); s.gable(f, [[0, y], [f.length, y], [f.length, at(...q) + 0.01], [0, at(...p) + 0.01]], wall, 0, y, y + rise) })
  s.lid(ring, at, roof, 'metal')
}

const CREAM = '#e2d8c2', WHITE = '#e7e6e0', GREY = '#a7a9a8'

export const BLOCKS: Record<string, (s: Site, rings: Ring[]) => void> = {
  hilton(s, [ring]) {
    tower(s, ring, { top: 72, wall: { look: 'room', color: '#ece8dd', floor: 3.35 }, base: { top: 9, wall: { look: 'louvres', color: '#8c7b63' } }, bands: [[3.35, 0.9, 0.55, '#f0ece1']], rim: [0.6, '#5a4a3c'], plant: [0.62, 6.5, { look: 'darkGlass', color: '#4a4038' }] })
    // Dark eaves that flare out like a pagoda roof.
    s.walls([[72.4, grow(ring, 0.3)], [74.2, grow(ring, 2.2)]], { color: '#3f3a35' }).walls([[74.2, grow(ring, 2.2)], [77.5, grow(ring, -3)]], { color: '#4c4a42', skin: 'sheet' }).lid(grow(ring, -3), 77.5, '#5b5850')
    const f = facing(ring, -1, 0.1), g = facing(ring, 0.2, -1)
    for (const h of [f, g]) s.letters(h, h.length / 2, 81, 15, 'HILTON', '#f4f7ff', -3.6)
  },
  hilton_podium(s, [ring]) {
    s.mass(ring, 0, 9, { look: 'shops', color: '#a08a6c', floor: 4.5 }, { roof: '#5d7a48' }).hoop(ring, 1.4, 0.3, 8.6, 9.4, '#6b4630')
    for (const [x, z, w, d] of [[-45, -580, 30, 60], [-10, -548, 36, 22]]) s.hip(rect(x, z, w, d, 0), 9.4, 5.5, { over: 1.2, color: '#4d6b52', wall: '#8b7558' })
  },
  galadari(s, [ring]) {
    tower(s, ring, { top: 45, wall: { look: 'room', color: CREAM, floor: 3.15 }, base: { top: 9.5, out: 6, wall: { color: '#d8cdb5', skin: 'concrete' } }, fins: [[4.4, 0.55, 0.85, '#e9dfc9']], bands: [[3.15, 0.8, 0.75, '#e6dcc6']], rim: [2, CREAM], plant: [0.7, 4, { look: 'louvres', color: '#cfc4ad' }] })
    for (const f of [facing(ring, -0.02, 1), facing(ring, 0, -1)]) s.letters(f, f.length * 0.85, 44, 15, 'GALADARI', '#6d3f4d', 1.1)
  },
  transworks(s, [ring]) {
    // Two bare concrete shafts nobody finished, with netting still up on top.
    const [a, b]: Ring[] = [[[-4.4, -785], [21, -780.5], [17, -755], [-9.4, -757.5]], [[25, -779.8], [50.9, -775.2], [45.7, -746.3], [20.4, -751]]]
    s.walls([[0, ring], [26, ring]], { look: 'frame', color: '#9d988d', floor: 5.2 }).lid(ring, 26, '#a39e92')
    for (const [r, top] of [[a, 152], [b, 160]] as const) { s.walls([[26, r], [top, r]], { look: 'frame', color: '#a19c92', floor: 3.9 }).lid(r, top, '#a39e92').walls([[top - 16, grow(r, 0.7)], [top + 2, grow(r, 0.7)]], { color: '#4f7567', skin: 'concrete' }).fins(r, 6.4, 0.9, 0.3, 26, top - 16, '#aaa59a') }
    s.block(21.5, -766, 9, 16, 26, 156, 0.18, '#8f8a80')
    // Tower crane.
    s.block(24, -766, 1.8, 1.8, 156, 184, 0.18, '#d9b23a', 'steel').beam([24, 182, -766], [68, 184, -750], 1.1, 1.3, '#d9b23a', 'steel').beam([24, 182, -766], [8, 181, -772], 1.3, 1.5, '#d9b23a', 'steel').beam([24, 189, -766], [58, 184.4, -753.6], 0.2, 0.2, '#6f6a5c', 'steel').beam([24, 184, -766], [24, 189.4, -766], 0.9, 0.9, '#d9b23a', 'steel').block(9.5, -771.4, 3.4, 2.6, 178.5, 181, 0.35, '#8a857a')
  },
  luna(s, [ring]) {
    tower(s, ring, { top: 158, wall: { look: 'tealGrid', color: '#c9cfd0', floor: 3.3 }, base: { top: 32, out: 1.5, wall: { look: 'slats', color: '#66775c', floor: 27 } }, bands: [[3.3, 0.35, 1.3, '#edeeea']], strips: [{ at: [[0.02, 0.16], [0.42, 0.58], [0.84, 0.98]], d: 1.9, wall: { look: 'punched', color: '#d9dcda', floor: 3.3 }, rise: 5, edge: '#eceeea' }], fins: [[13, 0.5, 2.3, '#7c8f73']], rim: [1.4, '#eceeea'], plant: [0.7, 6, { look: 'tealGlass', color: '#dfe2df' }] })
    s.fins(scaled(ring, 0.86), 6, 0.5, 0.5, 158, 169, '#eceeea').hoop(scaled(ring, 0.86), 0.4, 0.6, 168, 169.4, '#eceeea', 'concrete', true)
  },
  on320(s, rings) {
    // Three towers striped in greys, sand and yellow.
    rings.forEach((ring, k) => {
      const top = 132 + k * 3, tint = ['#8a8d8e', '#d3b049', '#77797a'][k]
      tower(s, ring, { top, wall: { look: 'punched', color: '#dcd7ca', floor: 3.2 }, base: { top: 18, wall: { look: 'louvres', color: '#4b4744' } }, strips: [{ over: 7, at: [[0.06, 0.24], [0.76, 0.94]], d: 0.7, wall: { look: 'homes', color: '#eceae3', floor: 3.2 }, rise: 3 }, { over: 7, at: [[0.42, 0.58]], d: 1, wall: { look: 'punched', color: tint, floor: 3.2 }, rise: 6 }], rim: [1.4, '#efeee8'] })
    })
  },
  trizen1(s, [ring]) { triZen(s, ring, 188) },
  trizen2(s, [ring]) { triZen(s, ring, 182) },
  trizen3(s, [ring]) { triZen(s, ring, 176) },
  empire_a(s, [ring]) { empire(s, ring, 128) },
  empire_b(s, [ring]) { empire(s, ring, 114) },
  access(s, [ring]) {
    const top = 104, front = edge(ring, 1), side = edge(ring, 0)
    tower(s, ring, { top, wall: { look: 'strips', color: '#e8e9e6', floor: 3.75 }, base: { top: 18, wall: { look: 'slats', color: '#7f8f86', floor: 13 } }, rim: [1, '#e8e9e6'], plant: [0.4, 5, { color: '#dfe0dc' }] })
    for (const f of [front, side]) s.panel(f, 0, f.length * 0.72, 18, top + 3, -0.3, 1.1, { look: 'tealGlass', color: '#4c8a86', floor: 3.75 }, '#3d6e6c')
    // White square frame let into the glass, and the tilted canopy on the roof.
    const u = side.length * 0.36, y = 58
    s.use({ color: '#f2f3f0' })
    for (const [a, b, c, d] of [[-5, 5, 5, 3.8], [-5, 5, -3.8, -5], [-5, -3.8, 5, -5], [3.8, 5, 5, -5]]) s.box(side, u + a, u + b, y + Math.min(c, d), y + Math.max(c, d), 0.9, 1.9, 'k')
    const deck = rect(...middle(ring), 34, 24, Math.atan2(side.tz, side.tx)), slope = (x: number, z: number) => top + 9 + ((x - middle(ring)[0]) * side.nx + (z - middle(ring)[1]) * side.nz) * 0.22
    s.lid(deck, slope, '#5d6466', 'metal').lid(deck, (x, z) => slope(x, z) - 0.4, '#d9dbd8', 'metal', true)
    for (const [x, z] of scaled(deck, 0.8)) s.beam([x, top, z], [x, slope(x, z), z], 0.5, 0.5, '#e4e5e2', 'metal')
  },
  hilton_homes(s, [ring]) {
    tower(s, ring, { top: 116, wall: { look: 'punched', color: '#e3dac8', floor: 3.2 }, base: { top: 14, wall: { look: 'louvres', color: '#cbbfa8' } }, strips: [{ at: [[0.36, 0.64]], d: 0.9, wall: { look: 'loggia', color: '#694d42', floor: 3.2 }, rise: 6 }, { at: [[0.02, 0.12], [0.88, 0.98]], d: 0.6, wall: { look: 'homes', color: '#efe8d9', floor: 3.2 }, rise: 2 }], rim: [1.6, '#efe8d9'], plant: [0.55, 7, { look: 'punched', color: '#e3dac8' }] })
    for (const [x, z] of scaled(ring, 0.5)) s.block(x, z, 5, 5, 116, 124, 0.5, '#694d42').lathe(x, z, [[2.4, 124], [1, 128], [0.2, 134], [0.05, 139]], { color: '#e9e3d6', skin: 'metal' }, 8)
  },
  monarch(s, [ring]) { homes(s, ring, 106, '#e9e4d6', '#b9ac93') },
  emperor(s, [ring]) { homes(s, ring, 104, '#ece7db', '#8d9ba3') },
  crescat(s, [ring]) { homes(s, ring, 95, '#e6dfcd', '#a98f74') },
  iceland(s, [ring]) {
    tower(s, ring, { top: 123, wall: { look: 'homes', color: '#e9e8e2', floor: 3.3 }, base: { top: 16, wall: { look: 'louvres', color: '#d9d5ca' } }, strips: [{ over: 40, at: [[0.0, 0.1], [0.45, 0.55], [0.9, 1]], d: 1.1, wall: { look: 'punched', color: '#f0efe9', floor: 3.3 }, rise: 5 }, { over: 40, at: [[0.12, 0.2], [0.8, 0.88]], d: 0.6, wall: { look: 'tealGlass', color: '#c6cfd2', floor: 3.3 } }], bands: [[23.1, 0.9, 1.2, '#f3f2ec']], rim: [2, '#f3f2ec'] })
  },
  capital_trust(s, [ring]) {
    tower(s, ring, { top: 109, wall: { look: 'homes', color: '#e8e8e4', floor: 3.3 }, base: { top: 13, wall: { look: 'louvres', color: '#8c9499' } }, strips: [{ over: 20, at: [[0.4, 0.6]], d: 0.8, wall: { look: 'blueGlass', color: '#e3e6e8', floor: 3.3 }, rise: 4 }], fins: [[14, 1, 1.2, '#f2f2ee']], rim: [2, '#f2f2ee'] })
  },
  destiny(s, [ring]) {
    // Stopped short of completion: bare floors below, blind grey fronts and a top cut at a slant.
    const wall = { look: 'loggia', color: '#8e9394', floor: 3.4 } as const
    s.walls([[0, ring], [30, ring]], { look: 'frame', color: '#a09c94', floor: 5 }).lid(ring, 30, '#a09c94')
    tower(s, ring, { top: 172, wall, base: undefined, strips: [{ over: 20, at: [[0.05, 0.3], [0.64, 0.9]], d: 0.9, wall: { look: 'punched', color: '#7f8688', floor: 3.4 }, rise: 2 }], bands: [[3.4, 0.3, 0.9, '#c3c5c3']], rim: [0, GREY], plant: [0.5, 0, wall] })
    slanted(s, ring, 172, 22, 0.2, -1, { look: 'punched', color: '#9da1a1', floor: 3.4 })
  },
  metro_a(s, [ring]) { slabs(s, ring, 96, '#e6d59a') },
  metro_b(s, [ring]) { slabs(s, ring, 96, '#ead9a4') },
  metro_c(s, [ring]) { slabs(s, ring, 77, '#dfce93') },
  sampath(s, [ring]) {
    // Bronze mirror glass in three steps with chamfered crowns.
    const wall = { look: 'goldGlass', color: '#7a6640', floor: 3.8 } as const
    s.walls([[0, ring], [12, ring]], { look: 'shops', color: '#7d6b52', floor: 6 })
    let y = 12
    for (const [k, h] of [[1, 34], [0.86, 20], [0.7, 14]]) { const r = scaled(ring, k); s.walls([[y, r], [y + h, r]], wall).lid(r, y + h, '#7f7560').hoop(r, 0.3, 0.3, y + h - 0.4, y + h + 1, '#92805a', 'metal', true); y += h }
    s.walls([[80, scaled(ring, 0.5)], [88, scaled(ring, 0.36)]], wall).lid(scaled(ring, 0.36), 88, '#7f7560')
    for (const f of [facing(ring, 1, 0.5), facing(ring, -1, 0.2)]) s.letters(f, f.length / 2, 42, 18, 'SAMPATH BANK', '#f6efe0', 0.4)
  },
  nawaloka(s, [ring]) {
    tower(s, ring, { top: 58, wall: { look: 'strips', color: '#8b7362', floor: 3.6 }, base: { top: 9, wall: { look: 'shops', color: '#c9beab', floor: 4.5 } }, bands: [[3.6, 0.7, 0.35, '#b8a48f']], rim: [1.4, '#8b7362'] })
    // The green blade with the name running up it.
    const f = facing(ring, -1, 0.3), m = f.length / 2
    s.use({ color: '#1f8f7d', skin: 'metal' }).box(f, m - 5.5, m + 5.5, 0, 71, -4, 3, '')
    for (const y of [16, 26, 36, 46, 56]) s.box(f, m + 5.4, m + 6.2, y, y + 1, -4, 3.3, '')
    s.letters(f, m, 38, 46, 'NAWALOKA', '#f3f8f5', 3.1, true)
  },
  hnb(s, [ring]) {
    tower(s, ring, { top: 70, wall: { look: 'square', color: '#dccdb0', floor: 3.6 }, base: { top: 12, wall: { look: 'shops', color: '#a98f6d', floor: 6 } }, strips: [{ over: 20, at: [[0.36, 0.64]], d: 0.7, wall: { look: 'strips', color: '#75604f', floor: 3.6 }, rise: 5 }], rim: [2, '#e6d9bf'] })
    for (const f of [facing(ring, 1, 0.2), facing(ring, 0, 1)]) s.letters(f, f.length / 2, 72, 13, 'HNB', '#1f4a8c', 1)
  },
  seylan(s, [ring]) {
    tower(s, ring, { top: 78, wall: { look: 'strips', color: '#ecebe6', floor: 3.6 }, base: { top: 10, wall: { look: 'shops', color: '#d9d5cb', floor: 5 } }, strips: [{ at: [[0.44, 0.56]], d: 0.9, wall: { color: '#8e4a6d', skin: 'metal' }, rise: 4 }, { at: [[0, 0.09], [0.91, 1]], d: 0.6, wall: { look: 'punched', color: '#f1f0eb', floor: 3.6 }, rise: 3 }], rim: [1.4, '#f1f0eb'] })
    canopy(s, ring, 86)
    for (const f of [facing(ring, 0, 1), facing(ring, 0, -1)]) s.letters(f, f.length * 0.26, 74.5, 17, 'SEYLAN TOWERS', '#8c2f5e', 0.4)
  },
  seylan_homes(s, [ring]) {
    tower(s, ring, { top: 56, wall: { look: 'homes', color: '#eceae3', floor: 3.2 }, base: { top: 8, wall: { look: 'shops', color: '#d9d5cb', floor: 4 } }, fins: [[7, 0.8, 1.2, '#f1f0eb']], bands: [[3.2, 0.5, 1, '#f1f0eb']], rim: [1.2, '#f1f0eb'] })
    canopy(s, ring, 62)
  },
  seylan_fort(s, [ring]) { tower(s, ring, { top: 37, wall: { look: 'blueGlass', color: '#d5d6d2', floor: 3.6 }, base: { top: 8, wall: { look: 'shops', color: '#c5bdb0', floor: 4 } }, fins: [[9, 1.2, 0.9, '#dcdcd7']], rim: [1.6, '#dcdcd7'] }) },
  peoples_bank(s, [ring]) {
    tower(s, ring, { top: 70, wall: { look: 'room', color: '#63353a', floor: 3.5 }, base: { top: 9, wall: { look: 'shops', color: '#c9c0b2', floor: 4.5 } }, bands: [[3.5, 1.1, 0.8, '#875052']], strips: [{ at: [[0, 0.12], [0.88, 1]], d: 1.1, wall: { color: '#743d40', skin: 'concrete' }, rise: 3 }], rim: [2, '#e3ddd2'] })
    for (const f of [facing(ring, 1, 0), facing(ring, 0, -1)]) s.letters(f, f.length / 2, 73.5, 20, "PEOPLE'S BANK", '#f2d13c', 0.4)
  },
  peoples_tower(s, [ring]) {
    tower(s, ring, { top: 84, wall: { look: 'galleOffice', color: '#6d7276', floor: 3.7 }, base: { top: 14, wall: { look: 'darkGlass', color: '#565b5f', floor: 4.5 } }, strips: [{ over: 14, at: [[0, 0.16], [0.84, 1]], d: 0.6, wall: { look: 'darkGlass', color: '#3b4044', floor: 3.7 }, rise: 5 }], rim: [1.4, '#4a4f53'] })
    s.fins(ring, 4, 0.3, 0.2, 85, 90, '#8b9093', 'steel')
    const f = facing(ring, -1, 0.3)
    s.letters(f, f.length / 2, 88, 20, "PEOPLE'S BANK", '#f2d13c', 0.4)
  },
  inland_revenue(s, [ring]) { tower(s, ring, { top: 71, wall: { look: 'room', color: '#6b4d3f', floor: 3.5 }, base: { top: 9, wall: { look: 'shops', color: '#c7a588', floor: 4.5 } }, bands: [[3.5, 1.2, 0.9, '#a98b74']], strips: [{ at: [[0.42, 0.58]], d: 1.2, wall: { color: '#876553', skin: 'concrete' }, rise: 5 }], rim: [2, '#a98b74'] }) },
  electricity_board(s, [ring]) { tower(s, ring, { top: 47, wall: { look: 'strips', color: '#cfc6ae', floor: 3.6 }, base: { top: 6, wall: { look: 'louvres', color: '#b8ae96' } }, bands: [[3.6, 1.3, 0.9, '#d8cfb8']], strips: [{ under: 26, over: 9, at: [[0.1, 0.9]], d: 1.1, wall: { color: '#d3cab3', skin: 'concrete' }, rise: 3 }], rim: [1.6, '#d8cfb8'] }) },
  air_force(s, [ring]) { tower(s, ring, { top: 42, wall: { look: 'punched', color: WHITE, floor: 3.5 }, base: { top: 7, wall: { look: 'shops', color: '#c9ced2', floor: 7 } }, strips: [{ over: 14, at: [[0.34, 0.66]], d: 0.8, wall: { look: 'blueGlass', color: '#3f74ad', floor: 3.5 }, rise: 2 }], rim: [1.8, WHITE] }) },
  central_bank(s, [ring]) {
    s.walls([[0, ring], [7, ring]], { look: 'arcade', color: '#6d4c3c', floor: 7 }).walls([[7, ring], [36, ring]], { look: 'grille', color: '#d9d7ce', floor: 3.6 }).lid(ring, 36, '#aaa79c').hoop(ring, 0.8, 0.4, 6.6, 8, '#d9d7ce').hoop(ring, 0.6, 0.4, 35, 37.6, '#dedcd3', 'concrete', true)
    for (const y of [14.4, 21.6, 28.8]) s.hoop(ring, 0.5, 0.1, y - 0.5, y, '#e2e0d7')
  },
  central_bank_annex(s, [ring]) { tower(s, ring, { top: 28, wall: { look: 'grille', color: '#d3d0c5', floor: 3.6 }, base: { top: 7, wall: { look: 'arcade', color: '#6d4c3c', floor: 7 } }, bands: [[7.2, 0.6, 0.6, '#dedcd3']], rim: [1.6, '#dedcd3'] }) },
  post_office(s, [ring]) {
    const RED = '#93403e'
    s.walls([[0, ring], [27, ring]], { look: 'square', color: RED, floor: 3.6, ground: 4.5 }).lid(ring, 27, '#9b8a80').hoop(ring, 0.35, 0.3, 26.4, 28, RED, 'concrete', true)
    for (let y = 4.5; y < 26; y += 3.6) s.hoop(ring, 0.5, 0.1, y - 0.3, y + 0.1, '#e9d9c4')
    // Blank stair tower with one column of small windows.
    const f = facing(ring, 1, 0.5), t = rect(1436, -101, 13, 17, Math.atan2(f.tz, f.tx)), g = facing(t, 1, 0.5)
    s.mass(t, 0, 41, { color: '#9b4543', skin: 'concrete' }, { rim: 1 }).panel(g, g.length / 2 - 1.6, g.length / 2 + 1.6, 6, 39, -0.1, 0.12, { look: 'punched', color: '#a34d4a', floor: 3.6 })
  },
  cinnamon_grand(s, [ring]) {
    const TAN = '#ddcfb2'
    s.walls([[0, ring], [6, ring]], { look: 'shops', color: '#b59b74', floor: 6 }).lid(ring, 6, '#b8ae98').hoop(ring, 1.6, 0.4, 5.6, 7, TAN, 'concrete', true)
    // Two room blocks at an angle over the lobby floor.
    for (const [x, z, w, d, a] of [[373, 967, 74, 26, 1.27], [444, 1006, 92, 24, -0.29], [408, 946, 46, 18, 1.27]]) {
      const r = rect(x, z, w, d, a)
      s.walls([[6, r], [30, r]], { look: 'room', color: TAN, floor: 3.4 }).lid(r, 30, '#b8ae98').fins(r, 3.9, 0.35, 0.7, 6, 31, '#e8dcc3').hoop(r, 0.9, 0.4, 29.6, 31.4, '#e8dcc3', 'concrete', true)
      s.mass(scaled(r, 0.3), 30, 34, { color: TAN }, { rim: 0 })
    }
    const f = facing(rect(373, 967, 74, 26, 1.27), -1, 0.3)
    s.letters(f, f.length / 2, 33, 20, 'CINNAMON GRAND', '#c46aa8', 0)
  },
  parkland(s, [ring]) { tower(s, ring, { top: 57, wall: { look: 'blueGlass', color: '#dfe2e2', floor: 3.8 }, base: { top: 9, wall: { look: 'shops', color: '#c9cbca', floor: 4.5 } }, fins: [[8, 1, 1, '#e8eae9']], strips: [{ over: 40, at: [[0.4, 0.6]], d: 1.3, wall: { look: 'greenGlass', color: '#cfd6d6', floor: 3.8 }, rise: 4 }], rim: [1.8, '#e8eae9'] }) },
  union_place(s, [ring]) { tower(s, ring, { top: 56, wall: { look: 'strips', color: '#dcdeda', floor: 3.6 }, base: { top: 9, wall: { look: 'shops', color: '#bfc1be', floor: 4.5 } }, strips: [{ over: 14, at: [[0.0, 0.2]], d: 0.8, wall: { look: 'tealGlass', color: '#6f9ba0', floor: 3.6 }, rise: 5 }], rim: [1.6, '#e6e8e4'] }) },
  customs_tower(s, [ring]) {
    // Low old wings around a new white tower that still has its crane.
    s.mass(ring, 0, 15, { look: 'strips', color: '#d8d5ca', floor: 3.6 }, { roof: '#b3afa3' })
    const r = rect(257, -862, 27, 27, 0.15)
    tower(s, r, { top: 62, wall: { look: 'punched', color: '#efeeea', floor: 3.6 }, strips: [{ at: [[0.38, 0.62]], d: 0.3, wall: { look: 'frame', color: '#a59f94', floor: 3.6 } }], rim: [2, '#efeeea'] })
    s.block(257, -862, 1.7, 1.7, 62, 86, 0.2, '#a8504a', 'steel').beam([257, 85, -862], [291, 86, -878], 1, 1.2, '#a8504a', 'steel').beam([257, 85, -862], [245, 84.6, -856], 1.2, 1.4, '#a8504a', 'steel').beam([257, 86, -862], [257, 91, -862], 0.8, 0.8, '#a8504a', 'steel').beam([257, 91, -862], [283, 86.3, -874], 0.2, 0.2, '#6f6a5c', 'steel')
  },
}

/** Tri-Zen: bronze and grey piers over glass, a brown slatted car park, tops that step. */
function triZen(s: Site, ring: Ring, top: number) {
  tower(s, ring, {
    top, wall: { look: 'tealGrid', color: '#8b8883', floor: 3.2 }, base: { top: 30, out: 0.8, wall: { look: 'slats', color: '#5b4a40', floor: 25 }, roof: '#6f8257' },
    strips: [{ over: 12, at: [[0.0, 0.16], [0.84, 1]], d: 0.8, wall: { look: 'punched', color: '#77736f', floor: 3.2 }, rise: 6 }, { over: 5, under: 12, at: [[0.18, 0.82]], d: 0.5, wall: { look: 'loggia', color: '#84705f', floor: 3.2 }, rise: 3 }],
    fins: [[5.4, 0.5, 0.95, '#8c7864']], rim: [2.4, '#8b8883'], plant: [0.55, 9, { look: 'punched', color: '#8b8883' }],
  })
}
/** Empire Residencies: white and slate fronts under mono-pitch crowns. */
function empire(s: Site, ring: Ring, top: number) {
  tower(s, ring, { top, wall: { look: 'homes', color: '#e4e4df', floor: 3.2 }, base: { top: 16, wall: { look: 'louvres', color: '#5d6265' } }, strips: [{ over: 12, at: [[0.02, 0.2], [0.8, 0.98]], d: 0.9, wall: { look: 'punched', color: '#5b6266', floor: 3.2 } }, { over: 12, at: [[0.44, 0.56]], d: 1.1, wall: { look: 'punched', color: '#d9b24d', floor: 3.2 }, rise: 1 }], rim: [0, WHITE], plant: [0.5, 0, { color: WHITE }] })
  slanted(s, ring, top, 11, -0.4, 0.9, { look: 'punched', color: '#eeeeea', floor: 3.6 }, '#c9cccb')
}
/** Apartment towers of the nineties: pale render, stacked balconies, a coloured recess. */
function homes(s: Site, ring: Ring, top: number, color: string, accent: string) {
  tower(s, ring, { top, wall: { look: 'punched', color, floor: 3.15 }, base: { top: 11, wall: { look: 'louvres', color: '#cfc7b5' } }, strips: [{ over: 9, at: [[0.08, 0.36], [0.64, 0.92]], d: 1.1, wall: { look: 'loggia', color, floor: 3.15 }, rise: 2 }, { over: 9, at: [[0.44, 0.56]], d: 0.4, wall: { look: 'punched', color: accent, floor: 3.15 }, rise: 5 }], rim: [1.6, color], plant: [0.5, 7, { look: 'punched', color }] })
}
/** Metro Homes: long yellow slabs with rows of small windows. */
function slabs(s: Site, ring: Ring, top: number, color: string) {
  tower(s, ring, { top, wall: { look: 'punched', color, floor: 3.05 }, base: { top: 6, wall: { look: 'louvres', color: '#cdbf90' } }, strips: [{ over: 30, at: [[0.1, 0.22], [0.44, 0.56], [0.78, 0.9]], d: 0.9, wall: { look: 'loggia', color: '#f0e6c4', floor: 3.05 }, rise: 3 }], rim: [1.4, '#f0e6c4'], plant: [0.35, 5, { color: '#f0e6c4' }] })
}
/** Curved louvred roof on posts. */
function canopy(s: Site, ring: Ring, y: number) {
  const f = facing(ring, 0, 1), deep = edge(ring, 1).length + 3, n = 8, P = (u: number, k: number): Vec3 => MeshBuilder.at(f, u, y + Math.sin((k / n) * Math.PI) * 3.6, lerp(1.5, 1.5 - deep, k / n))
  for (let k = 0; k <= n; k++) s.beam(P(-1.5, k), P(f.length + 1.5, k), 1.1, 0.3, '#e7e8e4', 'metal')
  for (const u of [1, f.length / 2, f.length - 1]) { for (let k = 0; k < n; k++) s.beam(P(u, k), P(u, k + 1), 0.4, 0.7, '#d5d7d3', 'metal'); for (const k of [1, n - 1]) { const [x, h, z] = P(u, k); s.beam([x, y - 8, z], [x, h, z], 0.5, 0.5, '#d5d7d3', 'metal') } }
}
