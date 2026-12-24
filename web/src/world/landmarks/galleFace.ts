/** Around Galle Face Green: ITC Ratnadipa, One Galle Face, Galle Face Hotel and Taj Samudra. */
import { edge, facing, grow, middle, rect, scaled, type Landmark, type P2, type Ring, type Site, type Vec3 } from './site'

const SILVER = '#c9cfd1', WHITE = '#e6e6e1'

/** Glass tower behind leaning fins on a round-cornered outline, open at the foot, with a crown that rises to one side. */
function finned(s: Site, ring: Ring, y1: number, crown: number, high: P2) {
  const foot = 10, clad = { look: 'itc', color: SILVER, floor: 3.75, soft: false } as const, core = grow(ring, -5.5), [cx, cz] = middle(ring)
  s.walls([[0, core], [foot, core]], { look: 'shops', color: '#d8d6cf', floor: foot })
  s.use({ color: '#ecebe6' })
  for (const { f } of s.stations(grow(ring, -1.6), 8.2)) s.tube(f.x, f.z, 0.75, 0, foot, 12, false)
  s.lid(ring, foot, WHITE, 'metal', true)
  s.hoop(ring, 0.5, 0.2, foot, foot + 0.9, WHITE, 'metal')
  s.walls([[foot, ring], [y1, ring]], clad)
  s.lid(ring, y1, '#8f938f')
  s.mass(scaled(ring, 0.52), y1, y1 + 5.5, { color: '#aeb2b1', look: 'louvres' }, { rim: 0 })
  s.hoop(ring, 0.55, 0.4, y1 - 0.4, y1 + 0.5, WHITE, 'metal')
  // Fins of the crown carry on the lean of the ones on the walls.
  const reach = Math.max(...ring.map(([x, z]) => Math.hypot(x - cx, z - cz))), top = (x: number, z: number) => y1 + crown * (0.42 + 0.58 * Math.max(-0.4, ((x - cx) * high[0] + (z - cz) * high[1]) / reach))
  const spots = [...s.stations(ring, 2.9)].map(({ f }) => f), rail: Vec3[] = []
  for (const f of spots) {
    const h = top(f.x, f.z), a: Vec3 = [f.x + f.nx * 0.2, y1 - 0.5, f.z + f.nz * 0.2], b: Vec3 = [f.x - f.tx * (h - y1) * 0.5, h, f.z - f.tz * (h - y1) * 0.5]
    s.beam(a, b, 0.22, 0.5, SILVER, 'steel')
    rail.push([f.x, h - 0.6, f.z])
  }
  s.pipe([...rail, rail[0]], 0.22, SILVER, 6, 'steel')
}

export const itcRatnadipa: Landmark = (s, place) => {
  finned(s, place.ring('hotel'), 135, 9, [-0.6, 0.8])
  finned(s, place.ring('residences'), 225, 15, [-0.5, 0.86])
  // Sky bridge with its pool, carried by a bulging glass belly.
  const bridge = place.ring('bridge')
  s.walls([[88.5, grow(bridge, -2.6)], [90.5, grow(bridge, -0.4)], [94, bridge], [97.4, grow(bridge, -0.3)]], { look: 'greenGlass', color: SILVER, floor: 3 })
  s.lid(grow(bridge, -2.6), 88.5, SILVER, 'metal', true).lid(bridge, 97.4, '#b59d7a', 'concrete')
  s.hoop(bridge, 0.3, 0.1, 97.2, 97.6, WHITE, 'metal').railing(bridge, 97.5, 1.2)
  const [bx, bz] = middle(bridge), along = edge(bridge, 0)
  for (const k of [-1, 1]) s.block(bx + along.nx * k * 3.4, bz + along.nz * k * 3.4, 38, 3.4, 97.3, 97.52, Math.atan2(along.tz, along.tx), '#2f9fc4', 'glass')
  // Glass podium between the towers with the pool terrace on its roof, and the pavilion in the south.
  const deck: Ring = [[33, 197], [83, 197], [86, 218], [70, 223.5], [47, 236], [36, 236]]
  s.walls([[0, deck], [11.5, deck]], { look: 'greenGlass', color: WHITE, floor: 5.7 })
  s.lid(deck, 11.5, '#c8bfa8').hoop(deck, 0.9, 0.3, 11, 12.2, WHITE, 'metal').solid(deck)
  s.block(47, 208, 9, 20, 11.5, 11.85, 0.1, '#2f9fc4', 'glass')
  for (const [x, z, w, d] of [[64, 205, 14, 6], [70, 214, 10, 7], [60, 220, 9, 6]]) s.block(x, z, w, d, 11.5, 12.6, 0.2, '#4f6b34', 'blank')
  const pavilion = place.ring('pavilion')
  s.walls([[0, pavilion], [17, pavilion]], { look: 'greenGlass', color: WHITE, floor: 5.6 })
  s.lid(pavilion, 17, '#d4d3cd').hoop(pavilion, 1.2, 0.4, 16.4, 17.7, WHITE, 'metal')
  const [px, pz] = middle(pavilion)
  s.block(px, pz, 22, 14, 17, 20.5, 1.2, '#c4c9ca', 'metal')
  const sea = facing(place.ring('hotel'), -1, 0.4)
  s.letters(sea, sea.length * 0.5, 131.5, 15, 'ITC RATNADIPA', '#f1efe8', 1.2)
}

/** Tower of flats in charcoal with white piers and a white band every seventh floor. */
function galleHome(s: Site, ring: Ring, y1: number) {
  const y0 = 22.4, clad = { look: 'galleHomes', color: '#3a4047', floor: 3.35 } as const, core = grow(ring, -1.1)
  s.walls([[y0, core], [y1, core]], clad)
  s.lid(core, y1, '#8d9092')
  for (let i = 0; i < 4; i++) {
    const f = edge(ring, i), l = f.length
    // Each front is two shafts of rooms either side of a recess, framed in white.
    for (const [a, b] of [[0.6, l * 0.4], [l * 0.6, l - 0.6]]) s.panel(f, a, b, y0, y1 - (i % 2 ? 0 : 6.5), -1.1, 0.35, clad, '#4a5057')
    s.use({ color: '#dfe2e2' })
    for (const u of [0.35, l * 0.4, l * 0.5, l * 0.6, l - 0.35]) s.box(f, u - 0.36, u + 0.36, y0, y1 + (u === l * 0.5 ? 0 : 2), -0.6, 0.75)
    for (let y = y0 + 22; y < y1 - 6; y += 23.45) s.box(f, 0, l, y, y + 1.0, -0.6, 0.95, 'ks')
    for (let y = y0 + 3.35; y < y1 - 4; y += 3.35) { s.use({ color: '#9ba1a5' }); s.box(f, l * 0.41, l * 0.59, y - 0.3, y + 0.8, -1, 0.3, 'ks') }
  }
  // Open white frame around the roof.
  s.hoop(ring, 0.9, 0.5, y1 + 4.2, y1 + 5.6, '#eceeee', 'concrete', true)
  s.fins(ring, 6, 0.8, 0.8, y1 - 1, y1 + 4.3, '#eceeee')
  s.mass(scaled(ring, 0.55), y1, y1 + 5, { color: '#777d81' }, { rim: 0 })
}

export const oneGalleFace: Landmark = (s, place) => {
  const mall = place.ring('mall'), TAN = '#c4ac86'
  // Mall: shop windows, then travertine, brown and glass bays between white floor slabs.
  s.walls([[0, mall], [6.2, mall]], { look: 'shops', color: '#8d7355', floor: 6.2 })
  s.hoop(mall, 1.6, 0.3, 6.0, 6.8, WHITE)
  s.walls([[6.8, mall], [17.4, mall]], { look: 'travertine', color: TAN, floor: 5.3 }, ({ index, length }) => (length > 24 && index % 3 === 1 ? { look: 'shops', color: '#d9d2c4' } : length < 14 ? { look: 'louvres', color: '#e2ddd2' } : index % 4 === 2 ? { look: 'shops', color: '#6b4c3a' } : undefined))
  s.hoop(mall, 0.8, 0.3, 17.3, 18.2, WHITE)
  s.walls([[18.2, grow(mall, -0.8)], [22.4, grow(mall, -0.8)]], { look: 'louvres', color: '#d9d4c8', floor: 4.2 })
  // Tall glass entrance hall on the city side.
  const hall = rect(55, -26, 24, 21, -0.27)
  s.walls([[0, hall], [30, hall]], { look: 'greenGlass', color: WHITE, floor: 7.5 }).lid(hall, 30, '#c9c5ba').hoop(hall, 1.4, 0.4, 29.4, 30.8, WHITE, 'metal', true)
  s.lid(mall, 22.4, '#bdb8ac').hoop(mall, 0.5, 0.3, 22.2, 23.6, WHITE, 'concrete', true)
  for (const [x, z, w, d, h, c] of [[-20, -20, 34, 20, 4.5, '#cfcac0'], [-55, -60, 22, 16, 3.6, '#8f9599'], [20, -40, 18, 26, 3.2, '#d8d4ca'], [-65, -165, 0, 0, 0, '#000000'], [30, -20, 14, 8, 5, '#9ba1a4'], [-5, 25, 20, 10, 3, '#6f8a4b'], [-20, -155, 26, 12, 2.4, '#5b7f3a']] as const) if (w) s.block(x, z, w, d, 22.4, 22.4 + h, -0.28, c, 'blank')
  s.block(-25, -152, 24, 9, 24.6, 24.9, -0.28, '#2fa3c8', 'glass')
  // The brand ring by the entrance.
  const gate = facing(mall, -0.95, 0.3), gx = gate.x + gate.tx * gate.length * 0.5 + gate.nx * 9, gz = gate.z + gate.tz * gate.length * 0.5 + gate.nz * 9
  s.pipe(Array.from({ length: 25 }, (_, i): Vec3 => { const a = (i / 24) * Math.PI * 2; return [gx + gate.tx * Math.cos(a) * 2.6, 3.4 + Math.sin(a) * 2.6, gz + gate.tz * Math.cos(a) * 2.6] }), 0.5, '#6f86b8', 8, 'steel')
  s.letters(gate, gate.length * 0.5, 11.5, 22, 'ONE GALLE FACE', '#f4f2ea', 0.5)

  // Shangri-La: cream grid on the long fronts, glass on the short ones, a dark crown with the sign.
  const hotel = place.ring('hotel'), CREAM = '#e3dccb'
  s.walls([[22.4, hotel], [127, hotel]], { look: 'shangri', color: CREAM, floor: 3.3 }, ({ length }) => (length < 42 ? { look: 'shangri', color: '#b9b3a4' } : undefined))
  s.fins(hotel, 60, 2.2, 0.5, 22.4, 131, CREAM)
  s.walls([[127, grow(hotel, -0.8)], [133, grow(hotel, -0.8)]], { look: 'darkGlass', color: '#5a5346', floor: 6 }).lid(hotel, 133, '#a9a599')
  s.hoop(hotel, 1.4, 0.5, 132.6, 134, '#cbb98f', 'metal', true)
  s.mass(scaled(hotel, 0.6), 133, 138, { color: '#8c8674', look: 'louvres' }, { rim: 0 })
  for (const f of [facing(hotel, 0.3, 1), facing(hotel, -0.3, -1), facing(hotel, -1, 0.3)]) s.letters(f, f.length / 2, 130, Math.min(26, f.length * 0.62), 'SHANGRI-LA', '#e8b64a', 0.1)

  // Office: charcoal with white blades on every floor and a white hat.
  const office = place.ring('office'), dark = '#30363c'
  s.walls([[22.4, office], [150, office]], { look: 'galleOffice', color: '#e4e6e5', floor: 3.9 })
  for (let i = 0; i < 4; i++) { const f = edge(office, i); for (const [a, b] of [[0, 4.2], [f.length - 4.2, f.length]]) s.panel(f, a, b, 22.4, 154, -0.3, 0.5, { look: 'darkGlass', color: '#4b5258', floor: 3.9 }, dark) }
  s.walls([[150, grow(office, -0.5)], [156, grow(office, -0.5)]], { look: 'darkGlass', color: dark, floor: 3 }).lid(office, 156, '#bfc1c0')
  s.hoop(office, 2.6, 0.6, 156, 157.4, '#f0f1ef', 'concrete', true).hoop(office, 1.2, 0, 149.6, 150.4, '#f0f1ef')
  s.fins(office, 13, 0.9, 1.6, 150, 156.2, '#f0f1ef')
  s.mass(scaled(office, 0.62), 156, 162, { color: '#d9dbda', look: 'louvres' }, { rim: 0 })
  for (const f of [facing(office, 1, -0.3), facing(office, -1, 0.3)]) {
    const p = (a: number): Vec3 => [f.x + f.tx * (f.length / 2 + Math.cos(a) * 1.9) + f.nx * 0.3, 153.2 + Math.sin(a) * 1.9, f.z + f.tz * (f.length / 2 + Math.cos(a) * 1.9) + f.nz * 0.3]
    s.pipe(Array.from({ length: 21 }, (_, i) => p((i / 20) * Math.PI * 2)), 0.32, '#ffffff', 6, 'lamp')
  }
  galleHome(s, place.ring('home1'), 190)
  galleHome(s, place.ring('home2'), 190)
}


/** Cream four-storey hotel around a lawn, tiled roofs with raised pavilions, arches on the ground floor. */
export const galleFaceHotel: Landmark = (s, place) => {
  const CREAM = '#e6dcc0', TRIM = '#efe7d0', TILE = '#a9502f', ring = place.ring('wings'), north = place.ring('north')
  // Ground floor arches around the whole block; the ranges stand on it around a garden that opens to the sea.
  for (let i = 0; i < place.count('wings'); i++) { // pieces that start at 5 m bridge the driveways
    const piece = place.ring('wings', i), high = place.base('wings', i) > 0
    if (high) s.lid(piece, 4.7, CREAM, 'concrete', true)
    else s.walls([[0, piece], [5, piece]], { look: 'arcade', color: CREAM, floor: 5 })
    s.lid(piece, 5, '#c2b393')
  }
  s.hoop([[159.6, 673], [204.3, 812.7], [91.2, 848.4], [46.5, 708.8]], 0.35, 0.2, 4.6, 5.4, TRIM)
  s.mass(north, 0, 12.6, { look: 'sash', color: CREAM, floor: 4.2 }, { rim: 0 })
  const turn = Math.atan2(771.5 - 673, 191.1 - 159.6), across = turn - Math.PI / 2
  const roof = (r: Ring, y: number, rise: number, over: number) => s.hoop(r, 0.8, 0.3, y - 0.5, y, TRIM).hip(r, y, rise, { over, color: TILE, wall: TRIM })
  for (const [x, z, w, d, a] of [[163.6, 724.2, 96, 23, turn], [143.8, 818.4, 106, 25, across], [94.9, 702.8, 86, 16.4, across], [79, 777, 46, 18, turn]]) {
    const r = rect(x, z, w, d, a)
    s.walls([[5, r], [17, r]], { look: 'sash', color: CREAM, floor: 4 })
    roof(r, 17, 5, 1)
  }
  roof(rect(129, 763, 84, 23, turn), 12.6, 4.6, 1)
  // Pavilions a storey higher over the corners and the middle.
  for (const [x, z, w, d] of [[149.3, 689.4, 24, 24], [163.2, 731, 26, 26], [185.6, 797.6, 25, 25], [105, 830, 22, 24]]) {
    const r = rect(x, z, w, d, turn)
    s.walls([[5, r], [21.4, r]], { look: 'sash', color: CREAM, floor: 4.1 })
    roof(r, 21.4, 5.4, 1.8)
  }
  s.block(103, 757, 30, 20, 5, 5.3, turn, '#5d7f3c', 'blank').block(97, 800, 22, 9, 5, 5.35, turn, '#36a9c9', 'glass')
  // Drive-in porch on the landward side.
  const g = facing(ring, 0.95, -0.3), m = g.length * 0.5
  s.columns(g, m - 9, m + 9, 6, 0.55, 0, 5.2, 7, CREAM).use({ color: CREAM }).box(g, m - 10.4, m + 10.4, 5.2, 6.6, 0, 8.2, 'k')
  s.letters(g, m, 15.4, 17, 'GALLE FACE HOTEL', '#7c4a2a', 0.5)
}

/** Terracotta roofs on two bent wings of banded balconies, with a white block between them. */
export const tajSamudra: Landmark = (s, place) => {
  const ring = place.ring('wings'), BROWN = '#7a5344', CREAM = '#e4d8bf', TILE = '#b4573a', top = 26
  s.walls([[0, grow(ring, -1.4)], [top, grow(ring, -1.4)]], { look: 'room', color: BROWN, floor: 3.35, ground: 5 })
  for (let y = 5; y < top; y += 3.0) s.hoop(ring, 0.25, 1.6, y, y + 1.05, y % 6 < 3 ? CREAM : '#94705c', 'concrete', true)
  s.lid(ring, top, '#a5583f')
  // Roof pieces follow the bend.
  for (const [x, z, w, d, a] of [[166, 425, 52, 26, 0.95], [185, 455, 42, 30, 1.2], [207, 523, 56, 34, 1.4], [212, 556, 34, 30, 1.57]]) s.hip(rect(x, z, w, d, a), top, 6.4, { over: 1.4, color: TILE, wall: CREAM })
  const block = rect(196, 489, 30, 44, 0.34)
  s.walls([[0, block], [33, block]], { look: 'room', color: '#ece6d8', floor: 3.4 }).lid(block, 33, '#b8ad9a').fins(block, 5.4, 0.9, 0.9, 0, 34, '#f1ece0')
  s.hip(block, 33.4, 7, { over: 1.8, color: TILE, wall: CREAM })
  const f = facing(block, -0.95, 0.3)
  s.letters(f, f.length / 2, 31, 18, 'TAJ SAMUDRA', '#c49a3a', 1.1)
  const p = facing(block, 0.95, -0.3)
  s.columns(p, p.length / 2 - 10, p.length / 2 + 10, 5, 0.5, 0, 5, 10, CREAM).use({ color: TILE }).box(p, p.length / 2 - 12, p.length / 2 + 12, 5, 6.2, 0, 12, 'k')
}
