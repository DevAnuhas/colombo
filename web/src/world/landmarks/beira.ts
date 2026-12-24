/** Around Beira Lake: Altair, Colombo City Centre and Cinnamon Life. */
import { circle, edge, facing, grow, lerp, middle, rect, scaled, type Frame, type Landmark, type P2, type Ring, type Vec3 } from './site'
import { frame, MeshBuilder } from '../../kit/MeshBuilder'

export const altair: Landmark = (s, place) => {
  const WHITE = '#e7e6df', podium = place.ring('podium'), upright = place.ring('upright')
  s.walls([[0, podium], [6, podium]], { look: 'shops', color: WHITE, floor: 6 })
  s.walls([[6, podium], [21, podium]], { look: 'louvres', color: WHITE, floor: 5 }).lid(podium, 21, '#c9c7be').hoop(podium, 0.5, 0.3, 20.6, 22.6, '#f0efe9', 'concrete', true)
  for (const y of [6, 11, 16]) s.hoop(podium, 0.5, 0, y - 0.6, y + 0.6, '#f0efe9')

  // Upright tower: punched windows all round, a stack of balconies up the middle of two fronts, a frame of open squares on top.
  const F = 3.52, y0 = 21, top = y0 + F * 61
  s.walls([[y0, upright], [top, upright]], { look: 'altairGrid', color: WHITE, floor: F }).lid(upright, top, '#b8b6ae')
  for (const f of [facing(upright, 0.39, 0.92), facing(upright, -0.39, -0.92), facing(upright, 0.92, -0.39)]) for (let i = 0; i < 61; i++) {
    const y = y0 + i * F, u = f.length * (i % 2 ? 0.16 : 0.34)
    s.use({ color: '#f0efe9' }).box(f, u, u + f.length * 0.5, y - 0.15, y + 0.12, 0, 1.7).box(f, u, u + f.length * 0.5, y + 0.12, y + 1.05, 1.55, 1.7, 'b')
  }
  s.fins(upright, 3.3, 0.7, 0.05, top, top + 6, WHITE).hoop(upright, 0.05, 0.7, top + 2.9, top + 3.5, WHITE, 'concrete', true).hoop(upright, 0.05, 0.7, top + 5.6, top + 6.4, WHITE, 'concrete', true)

  // The leaning tower. s runs from the upright one outwards along e, d across it along n.
  const e: P2 = [-0.92, 0.392], n: P2 = [0.392, 0.92], o: P2 = [1068.6 + n[0] * 1.2, 864.2 + n[1] * 1.2], DEEP = 31, meet = 137, roof = 217, steps = 19
  const outer = (y: number) => lerp(62, 19, (y - y0) / (roof - y0)), inner = (y: number) => (y < meet ? lerp(17, -1, (y - y0) / (meet - y0)) : -1)
  const P = (a: number, y: number, d: number): Vec3 => [o[0] + e[0] * a + n[0] * d, y, o[1] + e[1] * a + n[1] * d]
  for (let i = 0; i < steps; i++) {
    const a = lerp(y0, roof, i / steps), b = lerp(y0, roof, (i + 1) / steps), out = outer(a) - 1, over = outer(b) - 1
    for (const [d, k] of [[0, -1], [DEEP, 1]] as const) { // the long sides behind their zigzag
      s.use({ look: 'altairLean', color: WHITE, floor: (roof - y0) / steps / 3 }, a, b)
      s.quad([P(inner(a), a, d), P(out, a, d), P(out, b, d), P(inner(b), b, d)], [n[0] * k, 0, n[1] * k], [[inner(a) + 1.65, 66], [out + 1.65, 66], [out + 1.65, 66], [inner(b) + 1.65, 66]])
    }
    const f = frame(...([P(out, 0, DEEP), P(out, 0, 0)].flatMap((p) => [p[0], p[2]]) as [number, number, number, number])), g = f.nx * e[0] + f.nz * e[1] > 0 ? f : frame(...([P(out, 0, 0), P(out, 0, DEEP)].flatMap((p) => [p[0], p[2]]) as [number, number, number, number]))
    s.panel(g, 0, DEEP, a, b, -0.5, 0, { look: 'loggia', color: WHITE, floor: (b - a) / 3 })
    // Terrace on every step, its corners drawn out like the teeth of a saw.
    s.use({ color: '#f1f0ea' }).box(g, -0.4, DEEP + 0.4, b - 0.35, b + 0.1, -(out - over) - 0.5, 1.5, 'k').box(g, -0.4, DEEP + 0.4, b + 0.1, b + 1.1, 1.3, 1.5)
    for (const d of [0, DEEP * 0.33, DEEP * 0.67, DEEP]) s.box(g, d - 0.25, d + 0.25, b - 3.6, b, 0, 1.4)
    if (a < meet) {
      const t = Math.min(b, meet), l = Math.hypot(inner(a) - inner(t), t - a), m: Vec3 = [-e[0] * ((t - a) / l), -(inner(a) - inner(t)) / l, -e[1] * ((t - a) / l)]
      s.use({ look: 'altairGrid', color: WHITE, floor: (roof - y0) / steps / 3 }, a, b)
      s.quad([P(inner(a), a, 0), P(inner(a), a, DEEP), P(inner(t), t, DEEP), P(inner(t), t, 0)], m, [[0, DEEP], [DEEP, DEEP], [DEEP, DEEP], [0, DEEP]])
    }
    // White edge members that outline the lean.
    for (const d of [0, DEEP]) if (a < meet) s.beam(P(inner(a) + 0.4, a, d), P(inner(Math.min(b, meet)) + 0.4, Math.min(b, meet), d), 1.1, 1.1, '#f1f0ea')
  }
  const cap = [P(-1, 0, 0), P(outer(roof), 0, 0), P(outer(roof), 0, DEEP), P(-1, 0, DEEP)].map((p): P2 => [p[0], p[2]]), lid: Ring = edge(cap, 0).nx * n[0] + edge(cap, 0).nz * n[1] < 0 ? cap : cap.reverse()
  s.lid(lid, roof, '#c9c7be').fins(lid, 3.3, 0.7, 0.05, roof, roof + 6.5, WHITE).hoop(lid, 0.05, 0.7, roof + 5.9, roof + 6.7, WHITE, 'concrete', true)
}

export const cityCentre: Landmark = (s, place) => {
  const mall = place.ring('mall'), tower = place.ring('tower'), STONE = '#d3c4a6'
  s.walls([[0, mall], [13, mall]], { look: 'shops', color: STONE, floor: 6.5 })
  s.hoop(mall, 1.8, 0.3, 6.2, 7, '#e9e4d8').hoop(mall, 1.2, 0.3, 12.8, 14, '#efece4')
  // Screen of coloured diamonds hung in front of the car park floors.
  s.walls([[14, grow(mall, -1)], [32.5, grow(mall, -1)]], { look: 'louvres', color: '#7a7262', floor: 3.1 })
  s.walls([[14.6, grow(mall, 0.9)], [32, grow(mall, 0.9)]], { look: 'lattice', color: '#cbbfa6', floor: 3.1 })
  s.hoop(mall, 1.3, 1.2, 32, 33.2, '#efece4')
  s.walls([[33.2, grow(mall, -2.5)], [39, grow(mall, -2.5)]], { look: 'cityTower', color: '#e2e6e6', floor: 5.8 }).lid(mall, 33.2, '#c9c3b4').lid(grow(mall, -2.5), 39, '#bdb8ab').hoop(grow(mall, -2.5), 1.6, 0.3, 38.6, 39.6, '#f0eee8', 'concrete', true)
  for (const { f } of s.stations(grow(mall, -0.6), 9)) s.use({ color: '#48692f', skin: 'concrete' }).box(f, -2.4, 2.4, 33.2, 34.6, -0.8, 0.4)

  s.walls([[0, tower], [142, tower]], { look: 'cityTower', color: '#e3e9ec', floor: 3.42 })
  for (let i = 0; i < 4; i++) {
    const f = edge(tower, i), m = f.length / 2
    for (const [a, b] of [[m - 8.2, m - 3.2], [m + 3.2, m + 8.2]]) s.panel(f, a, b, 58, 139, -1, 0.12, { look: 'loggia', color: '#dbe2e6', floor: 3.42 })
    s.use({ color: '#edf1f2', skin: 'metal' }).box(f, 0, 0.7, 40, 144, 0, 0.35).box(f, f.length - 0.7, f.length, 40, 144, 0, 0.35)
  }
  s.lid(tower, 142, '#b9bdbd').hoop(tower, 0.3, 0.4, 141.6, 144.5, '#e8edef', 'metal', true)
  s.walls([[142, scaled(tower, 0.72)], [150.5, scaled(tower, 0.72)]], { look: 'cityTower', color: '#eef2f3', floor: 4 }).lid(scaled(tower, 0.72), 150.5, '#c2c6c6')
  const f = facing(scaled(tower, 0.72), -0.9, 0.3), at = (a: number): Vec3 => MeshBuilder.at(f, f.length / 2 + Math.cos(a) * 2, 146.8 + Math.sin(a) * 2, 0.4)
  s.pipe(Array.from({ length: 15 }, (_, i) => at(0.8 + (i / 14) * 4.7)), 0.45, '#3fae8a', 6, 'lamp')
}

export const cinnamonLife: Landmark = (s, place) => {
  const SILVER = '#c3c8cb', STONE = '#a59d90', LIGHT = '#e4e1da'
  // Slab, drawn from its silhouette: distance along the long front and height. The south end is thicker and lower.
  const west = frame(349.9, 297, 308.7, 118.7), east = frame(330.8, 113.6, 371.7, 291.7), L = 183, clad = { look: 'circuit', color: '#d9dfe2', floor: 3.5 } as const
  const outline: [number, number][] = [[2, 0], [0, 40], [0, 66], [5, 78], [17, 124], [28, 133], [56, 139.5], [90, 139], [104, 131], [113, 122], [128, 117], [131, 111], [160, 107], [172, 97], [180, 82], [177, 55], [170, 36], [178, 0]]
  const thick = 23.4, mirror = (points: [number, number][]) => points.map(([u, y]): [number, number] => [L - u, y])
  const prism = (points: [number, number][], front: Frame, back: Frame | undefined, deep: number) => {
    s.gable(front, mirror(points), clad, 0, 0, 140)
    if (back) s.gable(back, points, clad, 0, 0, 140)
    points.forEach(([u, y], i) => {
      const [v, w] = points[(i + 1) % points.length]
      if (y + w < 1) return
      const a = MeshBuilder.at(front, L - u, y, 0), b = MeshBuilder.at(front, L - v, w, 0), c = MeshBuilder.at(front, L - v, w, -deep), d = MeshBuilder.at(front, L - u, y, -deep), l = Math.hypot(v - u, w - y), steep = Math.abs(w - y) / l > 0.55
      // Along the silhouette, up is to the left: the outside is (dy, -du) in the plane of the front.
      const n: Vec3 = [(front.tx * (w - y)) / l, (v - u) / l, (front.tz * (w - y)) / l]
      s.use(steep ? { look: 'punched', color: LIGHT, floor: 3.5 } : { color: SILVER, skin: 'metal' }, 0, 140)
      s.quad([a, b, c, d], n, [[0, deep], [0, deep], [deep, deep], [deep, deep]])
      s.beam(a, b, 1.5, 1.2, SILVER, 'metal')
      if (back) s.beam(d, c, 1.5, 1.2, SILVER, 'metal')
    })
  }
  prism(outline, west, east, thick)
  prism([[137, 0], [139, 60], [136, 92], [140, 100], [168, 97], [178, 82], [175, 55], [168, 36], [176, 0]], frame(349.9 - 10.9, 297 + 2.5, 308.7 - 10.9, 118.7 + 2.5), undefined, 12)

  // Rooms hung off the front, and the leg under the southern one.
  for (const [part, y0, y1] of [['north', 90, 115], ['south', 80, 105]] as const) {
    const box = place.ring(part)
    s.walls([[y0, box], [y1, box]], { look: 'circuit', color: '#cfd6d9', floor: 4.2 }).lid(box, y0, '#d9dcdd', 'metal', true).lid(box, y1, '#9ba0a2').hoop(box, 0.35, 0.4, y0 - 0.2, y0 + 1, '#e6e9ea', 'metal').hoop(box, 0.35, 0.4, y1 - 0.8, y1 + 0.6, '#e6e9ea', 'metal', true)
  }
  s.beam([296.5, 30, 240.5], [289.5, 80.5, 236], 6, 4.2, '#eef0f0', 'metal')

  // Podium: planks of stone, with the ballrooms, the pool box and the terrace on top.
  for (let i = 0; i < place.count('podium'); i++) {
    const ring = place.ring('podium', i), y0 = place.base('podium', i)
    if (i === 0) { s.mass(ring, 0, 24, { look: 'darkGlass', color: '#59636a', floor: 4.8 }, { roof: '#a7a59d' }); continue }
    if (i > 1) { s.mass(ring, y0, 21, { look: 'planks', color: STONE }, { roof: '#b5ab98' }); continue }
    s.walls([[0, ring], [5, ring]], { look: 'shops', color: '#a79f92', floor: 5 })
    s.walls([[5, ring], [21, ring]], { look: 'planks', color: STONE }).lid(ring, 21, '#c0ad90').hoop(ring, 0.5, 0.4, 20.6, 22.2, '#cfc9bd', 'concrete', true).hoop(ring, 1.1, 0.2, 4.7, 5.5, '#d7d2c7')
  }
  const hall: Ring = [[230.5, 163], [225, 140], [306, 121.5], [317, 170], [298, 175], [300, 185], [238, 199]]
  s.walls([[21, hall], [31, hall]], { look: 'punched', color: '#cfc3ae', floor: 5 }).lid(hall, 31, '#b9ad99').hoop(hall, 0.7, 0.4, 30.4, 32, '#ddd5c6', 'concrete', true)
  for (const [x, z, w, d, h] of [[250, 154, 36, 26, 8], [287, 148, 34, 30, 9], [262, 180, 30, 20, 7]]) {
    const box = rect(x, z, w, d, -0.225), [cx, cz] = middle(box)
    s.walls([[31, grow(box, -1.2)], [31 + h, box]], { look: 'lattice', color: '#5d7478', floor: 3 })
    // Folded glass roof with its ridge off centre.
    for (let i = 0; i < 4; i++) { const a = box[i], b = box[(i + 1) % 4], g = edge(box, i), l = Math.hypot(d / 2, 3); s.use({ color: '#93a5a4', skin: 'glass' }).triangle([[a[0], 31 + h, a[1]], [b[0], 31 + h, b[1]], [cx + 3, 34 + h, cz]], [(g.nx * 3) / l, d / 2 / l, (g.nz * 3) / l]) }
    for (const p of box) s.beam([p[0], 31 + h, p[1]], [cx + 3, 34 + h, cz], 0.5, 0.5, '#d5d3cb', 'metal')
    s.hoop(box, 0.4, 0.4, 30.6 + h, 31.4 + h, '#d5d3cb', 'metal')
  }
  const pool = rect(270, 268, 44, 26, -0.23)
  s.walls([[21, grow(pool, -3)], [25, grow(pool, -1)], [34, pool]], { look: 'planks', color: '#e3dfd6' }).lid(pool, 34, '#c8b594').lid(grow(pool, -1), 25, '#e3dfd6', 'concrete', true).hoop(pool, 0.4, 0.4, 33.4, 35, '#efece5', 'concrete', true)
  s.block(268, 262, 30, 9, 34, 34.4, -0.23, '#34b1cf', 'glass')
  const front = edge(place.ring('podium', 1), place.ring('podium', 1).length - 2), side = edge(place.ring('podium', 1), 0)
  for (const f of [front, side]) s.letters(f, f.length * 0.5, 15, Math.min(34, f.length * 0.8), 'CITY OF DREAMS', '#f6f4ee', 0.4)

  // Dark glass offices behind, then the two white apartment towers.
  const office = rect(378, 260, 29, 36, -0.225)
  s.walls([[0, office], [122, office]], { look: 'darkGlass', color: '#2b353b', floor: 3.9 }).lid(office, 122, '#6f7577').hoop(office, 0.15, 0.4, 121.5, 124, '#39454d', 'glass', true)
  for (const [part, h] of [['residence', 150], ['suites', 132]] as const) {
    const ring = place.ring(part)
    s.walls([[0, ring], [16, ring]], { look: 'planks', color: '#a39a8c' })
    s.walls([[16, ring], [h, ring]], { look: 'homes', color: '#eceae4', floor: 3.3 }).lid(ring, h, '#bab8b0').hoop(ring, 0.5, 0.4, h - 0.4, h + 1.4, '#f1efe9', 'concrete', true)
    s.fins(ring, 9.5, 1.4, 0.7, 16, h, '#f1efe9')
    s.mass(scaled(ring, 0.5), h, h + 7, { color: '#e6e4dd' }, { rim: 0.6 })
  }
}

export const twinPeaks: Landmark = (s, place) => {
  const WHITE = '#e4e7e6', a = place.ring('a'), b = place.ring('b')
  // Shared base: brown louvred car park with a glass storey and the pool deck on top.
  const [ax, az] = middle(a), [bx, bz] = middle(b), base = rect((ax + bx) / 2, (az + bz) / 2, 98, 40, Math.atan2(az - bz, ax - bx) + 0.08)
  for (const ring of [a, b]) s.walls([[0, grow(ring, 0.5)], [6, grow(ring, 0.5)]], { look: 'shops', color: '#d9d5cb', floor: 6 })
  s.walls([[6, base], [24, base]], { look: 'louvres', color: '#7d4a33', floor: 3 }).lid(base, 24, '#b9b2a2').lid(base, 6, '#c9c4b8', 'concrete', true).hoop(base, 0.4, 0.3, 23.6, 25.2, WHITE, 'concrete', true).hoop(base, 0.3, 0.2, 14.6, 15.6, WHITE)
  s.block((ax + bx) / 2, (az + bz) / 2, 26, 8, 24, 24.5, 0.6, '#36aecb', 'glass')
  for (const [ring, top, shift] of [[a, 156, 0], [b, 150, 1]] as const) {
    s.walls([[24, ring], [top, ring]], { look: 'tealGrid', color: WHITE, floor: 3.25 }).lid(ring, top, '#a9adac')
    for (let i = 0; i < 4; i++) {
      const f = edge(ring, i), l = f.length
      // Glass boxes that push out of the white grid at different heights.
      for (const [u0, u1, y0, y1] of i % 2 ? [[0.3, l * 0.5, 62 + shift * 16, 104 + shift * 10], [l * 0.55, l - 0.3, 112, top + 5]] : [[l * 0.42, l - 0.3, 40 + shift * 22, 92], [0.3, l * 0.5, 100 - shift * 12, top + 5]]) s.panel(f, u0, u1, y0, y1, -0.5, 1.3, { look: 'tealGlass', color: '#5e97a3', floor: 3.25 }, WHITE)
      s.use({ color: WHITE }).box(f, 0, 0.9, 24, top + 3, -0.2, 0.5).box(f, l - 0.9, l, 24, top + 3, -0.2, 0.5)
    }
    s.hoop(ring, 0.3, 0.5, top - 0.3, top + 2.2, WHITE, 'concrete', true).mass(scaled(ring, 0.6), top, top + 6, { look: 'louvres', color: '#cdd1d0' }, { rim: 0 })
  }
}

export const grandHyatt: Landmark = (s, place) => {
  const WHITE = '#e9ebe9', tower = place.ring('tower'), podium = place.ring('podium')
  s.walls([[0, podium], [7, podium]], { look: 'shops', color: WHITE, floor: 7 })
  s.walls([[7, podium], [34, podium]], { look: 'blueGlass', color: WHITE, floor: 4.5 }).lid(podium, 34, '#b7b7b0').hoop(podium, 0.6, 0.3, 33.6, 35.4, WHITE, 'concrete', true).fins(podium, 7.5, 1.1, 0.8, 7, 35, WHITE)
  s.walls([[0, tower], [204, tower]], { look: 'blueGlass', color: WHITE, floor: 3.9, ground: 7 })
  // White piers run up in pairs, crossed by belts where the use changes.
  s.fins(tower, 5.2, 0.75, 0.75, 7, 205, WHITE)
  for (const [y, h] of [[34, 1.6], [62, 2.6], [120, 1.2], [176, 2.6], [203, 2.2]]) s.hoop(tower, 1.1, 0.2, y, y + h, WHITE)
  const [x, z] = middle(tower), f = edge(tower, 0), turn = Math.atan2(f.tz, f.tx)
  let y = 204
  for (const [k, h] of [[0.86, 9], [0.7, 8], [0.52, 7]]) {
    const ring = scaled(tower, k)
    s.walls([[y, ring], [y + h, ring]], { look: 'blueGlass', color: WHITE, floor: h / 2 }).lid(ring, y + h, '#c9cbc8').fins(ring, 4.4, 0.7, 0.6, y, y + h + 1.6, WHITE).hoop(ring, 1.2, 0.3, y + h - 0.4, y + h + 1, WHITE)
    y += h
  }
  s.lid(tower, 204, '#c1c3c0')
  // Lantern and spire.
  s.walls([[y, rect(x, z, 14, 11, turn)], [y + 4.5, rect(x, z, 9, 7, turn)], [y + 6, rect(x, z, 4, 4, turn)]], { color: WHITE })
  s.lathe(x, z, [[1.6, y + 6], [1.5, y + 11], [0.7, y + 12], [0.55, y + 20], [0.1, y + 30]], { color: '#dfe3e4', skin: 'metal' }, 10)
  for (const g of [facing(tower, 0.3, -1), facing(tower, -0.3, 1)]) s.letters(g, g.length / 2, 198, 26, 'GRAND HYATT', '#fbfbf6', 1)
}

/** Cream terraces stepping down in both directions on a bent plan. */
export const cinnamonLakeside: Landmark = (s, place) => {
  const ring = place.ring('terraces'), CREAM = '#ded3ba'
  s.walls([[0, ring], [4.4, ring]], { look: 'shops', color: '#8d7358', floor: 4.4 })
  // Every second floor the two ends draw back towards the bend.
  const [cx, cz] = [489.6, -242.1], floors = 10
  for (let i = 0; i < floors; i++) {
    const k = 1 - Math.max(0, i - 3) * 0.062, y = 4.4 + i * 3.35, part = ring.map(([x, z]): P2 => { const far = Math.hypot(x - cx, z - cz) > 45; return far ? [cx + (x - cx) * k, cz + (z - cz) * k] : [x, z] })
    s.walls([[y, grow(part, -1.3)], [y + 3.35, grow(part, -1.3)]], { look: 'room', color: CREAM, floor: 3.35 })
    s.hoop(part, 0.35, 1.6, y - 0.35, y + 0.75, CREAM, 'concrete', true)
    s.lid(part, y + 0.02, '#c9c1ae')
    if (i === floors - 1) { s.lid(grow(part, -1.3), y + 3.35, '#c0b9a8').hoop(part, 0.6, 1.4, y + 3, y + 4.2, CREAM, 'concrete', true); const f = facing(part, 0.75, 0.6); s.letters(f, f.length / 2, y + 5.6, 22, 'CINNAMON LAKESIDE', '#c77fb4', -1) }
  }
  s.mass(circle(cx + 4, cz + 2, 7, 12), 4.4 + floors * 3.35, 43, { color: CREAM, look: 'louvres' })
}
