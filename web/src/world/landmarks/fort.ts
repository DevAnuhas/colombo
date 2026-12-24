/** Fort: the bank and trade towers, the Old Parliament and the Victorian fronts around the clock tower. */
import { circle, edge, facing, grow, middle, rect, TAU, type Frame, type Landmark, type P2, type Ring, type Site, type Vec3 } from './site'
import { MeshBuilder } from '../../kit/MeshBuilder'

/** Twin towers, round towards each other and the harbour: blue strip windows on the curve, granite with square windows on the flat backs. */
export const worldTradeCentre: Landmark = (s, place) => {
  const GRANITE = '#c0aea4'
  for (const part of ['west', 'east']) {
    const ring = place.ring(part), top = 146
    s.walls([[0, ring], [top, ring]], { look: 'strips', color: GRANITE, floor: 3.72, ground: 12 }, ({ length }) => (length < 30 ? { look: 'square', color: '#b3a59d' } : undefined))
    s.lid(ring, top, '#a19a94').hoop(ring, 0.35, 0.2, 11.4, 13, GRANITE)
    // Crown: a taller ribbed storey set back behind its own ledge.
    const crown = grow(ring, -0.7)
    s.hoop(ring, 0.4, 0.8, top - 0.3, top + 1, GRANITE, 'concrete', true)
    s.walls([[top, crown], [top + 7.5, crown]], { look: 'slats', color: GRANITE, floor: 7.5 }).fins(crown, 2.4, 0.7, 0.7, top, top + 8.4, '#cbbfb8').hoop(crown, 0.4, 0.5, top + 7.4, top + 8.2, GRANITE, 'concrete', true).lid(crown, top + 5, '#8f8a85')
    const [x, z] = middle(ring)
    s.lathe(x, z, [[0.25, top + 5], [0.06, top + 24]], { color: '#d5d8d8', skin: 'steel' }, 6)
  }
  const podium = place.ring('podium')
  s.walls([[0, podium], [15, podium]], { look: 'darkGlass', color: '#a99c95', floor: 5 }).lid(podium, 15, '#a8a29b').hoop(podium, 0.9, 0.3, 14, 16.2, GRANITE, 'concrete', true).hoop(podium, 0.5, 0, 5, 6.2, GRANITE)
  const f = facing(podium, 0, 1)
  s.use({ color: '#2c3236', skin: 'glass' }).box(f, f.length / 2 - 14, f.length / 2 + 14, 6.4, 7.2, 0, 9, 'k')
  s.use({ color: GRANITE })
  for (const u of [-13, -4.5, 4.5, 13]) s.box(f, f.length / 2 + u - 0.6, f.length / 2 + u + 0.6, 0, 6.4, 7.4, 8.6, 'tb')
}

/** White tiled drum with ribs, two dark belts and a glass crown. */
export const bankOfCeylon: Landmark = (s, { ring: part, at: [x, z] }) => {
  const WHITE = '#dfe2df', R = 19.6, round = (r: number): Ring => circle(x, z, r, 60, TAU / 40), ribs = 20
  s.walls([[0, round(R - 2.6)], [15, round(R - 2.6)]], { look: 'darkGlass', color: WHITE, floor: 5 })
  for (const [y0, y1] of [[15, 64], [67, 100]]) s.walls([[y0, round(R)], [y1, round(R)]], { look: 'tiles', color: WHITE, floor: 3.5 })
  s.lid(round(R), 15, WHITE, 'concrete', true)
  s.walls([[63.5, round(R - 1)], [67.5, round(R - 1)]], { look: 'darkGlass', color: '#3a4146', floor: 4 })
  s.lid(round(R), 64, '#9b9e9c').lid(round(R), 67, '#6d7070', 'concrete', true)
  s.hoop(round(R), 0.45, 0.2, 14.2, 15.6, WHITE).hoop(round(R), 0.6, 0.2, 99, 100.6, WHITE)
  // Ribs stand on the ground as columns and pass the belts.
  s.use({ color: '#eceeeb' })
  for (const { f } of s.stations(round(R), (TAU * R) / ribs)) {
    s.box(f, -0.75, 0.75, 0, 101, -2.4, 0.75, 'kb')
    s.box(f, -0.28, 0.28, 101, 108, -0.4, 0.5, 'k')
  }
  // Slanted glass crown with a white rim.
  s.walls([[100, round(R - 0.4)], [107.2, round(R - 2.6)]], { look: 'darkGlass', color: '#4a565e', floor: 3.6 }).lid(round(R - 2.6), 107.2, '#8d9090').hoop(round(R - 2.6), 0.5, 0.4, 106.6, 107.8, WHITE, 'concrete', true)
  s.lathe(x, z, [[6, 107.2], [6, 111]], { color: '#d3d6d4' }, 24).lid(circle(x, z, 6, 24), 111, '#b5b8b6')
  const south = facing([[x - R, z - R], [x + R, z - R], [x + R, z + R], [x - R, z + R]], 0, 1)
  s.letters({ ...south, x: x + R, z: z + R - 1.4 }, R, 104, 15, 'BANK OF CEYLON', '#f2c53a', 0)
  // Podium: battered white walls under a deep eave.
  const podium = part('podium')
  s.walls([[0, podium], [4.6, podium]], { look: 'darkGlass', color: WHITE, floor: 4.6 })
  const slope: Ring = [[-236, -640.7], [-200.8, -640.1], [-199, -585], [-236, -583.8]]
  s.walls([[4.6, grow(slope, 2.6)], [6, grow(slope, 2.6)], [14.5, grow(slope, -3.4)]], { color: WHITE, skin: 'concrete' }).lid(grow(slope, 2.6), 4.6, WHITE, 'concrete', true).lid(grow(slope, -3.4), 14.5, '#b9bab6')
  const f = facing(slope, 0, 1), at = MeshBuilder.at(f, f.length * 0.7, 10, 0.2)
  s.pipe(Array.from({ length: 19 }, (_, i): Vec3 => { const a = (i / 18) * TAU; return [at[0] + f.tx * Math.cos(a) * 2.2, 10 + Math.sin(a) * 2, at[2] + Math.sin(a) * -1.1] }), 0.28, '#c9992e', 6, 'steel')
}

/** Clock face that is lit at night. */
const dial = (s: Site, f: Frame, u: number, y: number, r: number, d: number) => s.gable(f, Array.from({ length: 20 }, (_, k): [number, number] => [u + Math.cos((k / 20) * TAU) * r, y + Math.sin((k / 20) * TAU) * r]), { color: '#f1ecdb', look: 'dial' }, d)

const SAND = '#cba67a'
/** Old Parliament: sandstone on a rusticated base, giant columns, a pedimented porch towards the sea and an attic over the hall. */
export const oldParliament: Landmark = (s, place) => {
  const ring = place.ring('hall'), hall: Ring = [[-243, -464], [-221, -464], [-220.2, -411.8], [-241.8, -411.6]]
  s.walls([[0, ring], [5, ring]], { look: 'arched', color: '#c09a68', floor: 5 }).hoop(ring, 0.35, 0.3, 4.7, 5.3, SAND).lid(ring, 5, '#c5a578')
  for (const y of [1.2, 2.4, 3.6]) s.hoop(ring, 0.12, 0, y, y + 0.5, '#b8925f', 'stone')
  s.walls([[5, grow(hall, -2)], [13.4, grow(hall, -2)]], { look: 'sash', color: '#a58560', floor: 4.2 })
  const back: Ring = [[-222.8, -451.8], [-200.5, -452.1], [-200.2, -424.7], [-222, -424.4]], porch: Ring = [[-241, -428.9], [-258.6, -428.9], [-258.9, -447.1], [-241, -447.3]]
  s.walls([[5, grow(back, -1.2)], [13.4, grow(back, -1.2)]], { look: 'sash', color: SAND, floor: 4.2 })
  for (const f of [facing(hall, -1, 0), facing(hall, 0, -1), facing(hall, 0, 1)]) s.columns(f, 1, f.length - 1, 3.6, 0.52, 5, 13.4, -0.7, '#d3b088')
  const front = facing(porch, -1, 0)
  s.columns(front, 1, front.length - 1, 3.2, 0.6, 5, 13.4, -0.9, '#d3b088').columns(front, 1, front.length - 1, 3.2, 0.6, 5, 13.4, -4.2, '#d3b088')
  // Entablature, cornice and balustrade around everything.
  s.walls([[13.4, ring], [15.6, ring]], { color: SAND }).lid(ring, 13.4, '#b8925f', 'concrete', true).lid(ring, 15.6, '#b3a184').hoop(ring, 0.9, 0.3, 15.3, 16, '#d2ae82').hoop(ring, 0.25, 0, 14.1, 14.4, '#d2ae82')
  s.balustrade(grow(ring.filter(([x]) => x > -250), -0.3), 16, '#cfab80') // the porch has its pediment instead
  s.pediment(front, -0.4, front.length + 0.4, 16, 3.9, 17, '#d2ae82', '#b58c5c', 0.2)
  const attic = rect(-232, -438, 14, 23, 0)
  s.mass(attic, 15.6, 20.6, { color: SAND }, { roof: '#a58d68', rim: 0 }).hoop(attic, 0.6, 0.3, 19.9, 20.7, '#d2ae82').mass(grow(attic, -1.6), 20.6, 21.9, { color: SAND }, { roof: '#a58d68', rim: 0 })
  s.lathe(-238.4, -438, [[1.5, 21.9], [1.3, 23], [0.5, 24.2], [0.02, 24.8]], { color: '#d2ae82' }, 8) // crest
  s.steps(front, 2, front.length - 2, 5, 13, '#cbab7c')
  s.use({ color: SAND }).box(front, 0.6, 2, 0, 5.8, 0, 6).box(front, front.length - 2, front.length - 0.6, 0, 5.8, 0, 6)
  s.solid([[-258, -446], [-258, -430], [-272, -430], [-272, -446]])
  const [x, , z] = MeshBuilder.at(front, front.length / 2, 0, -2)
  s.lathe(x, z, [[0.1, 19.6], [0.07, 28]], { color: '#e8e8e4', skin: 'steel' }, 6)
}

/** Old lighthouse and clock tower in the middle of Chatham Street. */
export const clockTower: Landmark = (s, { at: [x, z] }) => {
  const CREAM = '#ddd0ae', BROWN = '#7b5c48', sq = (w: number) => rect(x, z, w * 0.9, w * 0.9, 0.177) // 5.94 m square on the map
  s.walls([[0, sq(7.4)], [1.6, sq(7.4)], [2, sq(7)]], { color: '#b9a987', skin: 'stone' }).lid(sq(7), 2, CREAM)
  s.walls([[2, sq(6.6)], [15.5, sq(6.17)]], { look: 'arched', color: CREAM, floor: 6.75 }).walls([[15.5, sq(6.17)], [21, sq(6)]], { color: CREAM })
  for (let i = 0; i < 4; i++) { // quoins in alternate lengths
    const c = sq(6.7)[i], f = edge(sq(6.6), i), g = edge(sq(6.6), i + 3)
    s.use({ color: BROWN })
    for (let y = 2.2; y < 20; y += 1.1) { const k = 1 - ((y - 2) / 19) * 0.045, w = Math.round(y / 1.1) % 2 ? 1.1 : 0.7, p: P2 = [x + (c[0] - x) * k, z + (c[1] - z) * k]; s.box({ ...f, x: p[0], z: p[1] }, 0, w, y, y + 0.6, -0.3, 0.06, 'k').box({ ...g, x: p[0], z: p[1] }, -w, 0, y, y + 0.6, -0.3, 0.06, 'k') }
    const [cx, , cz] = MeshBuilder.at(edge(sq(6.05), i), 2.72, 0, 0.12), t = edge(sq(6), i)
    dial(s, t, t.length / 2, 18, 1.3, 0.13)
    s.pipe(Array.from({ length: 17 }, (_, k): Vec3 => { const a = (k / 16) * TAU; return [cx + t.tx * Math.cos(a) * 1.35, 18 + Math.sin(a) * 1.35, cz + t.tz * Math.cos(a) * 1.35] }), 0.16, BROWN, 6)
    for (const [a, l] of [[1.9, 1.05], [0.6, 0.75]]) s.beam([cx + t.nx * 0.1, 18, cz + t.nz * 0.1], [cx + t.nx * 0.1 + t.tx * Math.cos(a) * l, 18 + Math.sin(a) * l, cz + t.nz * 0.1 + t.tz * Math.cos(a) * l], 0.1, 0.1, '#1c1c1c', 'dark')
  }
  s.hoop(sq(6), 0.9, 0.2, 20.8, 21.7, CREAM).lid(sq(7.2), 21.7, '#c4b795').railing(sq(7.4), 21.7, 1.1, '#e2dcc8', 1.2)
  s.lathe(x, z, [[2.5, 21.7], [2.5, 22.6]], { color: CREAM }, 16)
  s.lathe(x, z, [[1.9, 22.6], [1.9, 25.4]], { skin: 'glass', color: '#8fa6ac' }, 16)
  for (const { f } of s.stations(circle(x, z, 1.95, 16), 0.78)) s.use({ color: '#e7e2d2', skin: 'metal' }).box(f, -0.05, 0.05, 22.6, 25.4, 0, 0.09, 'kb')
  s.lathe(x, z, [[2.3, 25.4], [2.2, 25.8], [1.6, 27], [0.6, 27.8], [0.18, 28.1], [0.12, 29.6], [0.01, 30.4]], { color: '#cfd3cf', skin: 'metal' }, 16)
}

/** Red brick with white dressings over a ground floor arcade. */
export const cargills: Landmark = (s, place) => {
  const ring = place.ring('block'), RED = '#84413b', TRIM = '#e6d9cb'
  s.walls([[0, ring], [6.4, ring]], { look: 'arcade', color: RED, floor: 6.4 }).walls([[6.4, ring], [15.4, ring]], { look: 'arched', color: RED, floor: 4.5 }).lid(ring, 15.4, '#8b5a4a')
  for (const [y, h, d] of [[6.2, 0.5, 0.4], [10.7, 0.25, 0.2], [15, 0.7, 0.7]]) s.hoop(ring, d, 0.2, y, y + h, TRIM)
  s.fins(ring, 4.2, 0.55, 0.22, 0, 15.2, RED).fins(ring, 4.2, 0.62, 0.3, 5.4, 6.2, TRIM)
  s.balustrade(ring, 15.6, RED, 1.3)
  for (const { f, i } of s.stations(ring, 8.4)) { const [x, , z] = MeshBuilder.at(f, 0, 0, -0.2); s.lathe(x, z, i % 2 ? [[0.35, 16.9], [0.2, 17.6], [0.45, 18.1], [0.02, 18.9]] : [[0.3, 16.9], [0.05, 18.4]], { color: TRIM }, 8) }
  // Curved gables over the long fronts and the canted corner with the clock.
  for (const f of [facing(ring, -1, 0), facing(ring, 1, 0), edge(ring, 1), facing(ring, 0, -1)]) {
    const m = f.length / 2, w = Math.min(4.6, f.length * 0.46), arc = Array.from({ length: 11 }, (_, k): [number, number] => { const a = (k / 10) * Math.PI; return [m + Math.cos(a) * w * 0.8, 18 + Math.sin(a) * 2.6] })
    s.gable(f, [[m - w, 15.6], [m + w, 15.6], [m + w, 18], ...arc, [m - w, 18]], { color: RED, skin: 'concrete' }, 0.25).gable({ ...f, x: f.x + f.tx * f.length, z: f.z + f.tz * f.length, tx: -f.tx, tz: -f.tz, nx: -f.nx, nz: -f.nz }, [[m - w, 15.6], [m + w, 15.6], [m + w, 18], ...arc, [m - w, 18]], { color: RED, skin: 'concrete' }, 0.05)
    s.pipe(arc.map(([u, y]) => MeshBuilder.at(f, u, y, 0.2)), 0.22, TRIM, 6)
  }
  for (const f of [facing(ring, -1, 0), facing(ring, 1, 0)]) s.letters(f, f.length * 0.5, 13.9, 14, 'CARGILLS', TRIM, 0.35)
}

/** White corner hotel with a turret facing the harbour. */
export const grandOriental: Landmark = (s, place) => {
  const ring = place.ring('block'), WHITE = '#e9e7df'
  s.walls([[0, ring], [5.4, ring]], { look: 'arcade', color: WHITE, floor: 5.4 }).walls([[5.4, ring], [17.5, ring]], { look: 'arched', color: WHITE, floor: 4 }).lid(ring, 17.5, '#a9a296')
  for (const [y, h, d] of [[5.2, 0.5, 0.45], [9.4, 0.25, 0.25], [13.4, 0.25, 0.25], [17, 0.8, 0.9]]) s.hoop(ring, d, 0.2, y, y + h, WHITE)
  s.fins(ring, 6.6, 0.8, 0.3, 5.4, 17, WHITE).balustrade(ring, 17.8, WHITE, 1.3)
  // Corner turret with its open crown.
  const [x, z] = [2.6, -1163.8], drum = circle(x, z, 9.2, 32)
  s.walls([[0, drum], [5.4, drum]], { look: 'arcade', color: WHITE, floor: 5.4 }).walls([[5.4, drum], [22.5, drum]], { look: 'arched', color: WHITE, floor: 4.27 }).lid(drum, 22.5, '#b9b3a6')
  for (const y of [5.2, 9.4, 13.6, 17.6]) s.hoop(drum, 0.4, 0.2, y, y + 0.45, WHITE)
  s.hoop(drum, 1, 0.3, 22, 22.9, WHITE).balustrade(drum, 22.9, WHITE, 1.2)
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.4, px = x + Math.cos(a) * 8, pz = z + Math.sin(a) * 8; s.block(px, pz, 2, 2, 22.6, 25.6, a, WHITE).lathe(px, pz, [[1.2, 25.6], [1.05, 26.3], [0.5, 27], [0.05, 27.6]], { color: WHITE }, 10) }
  const f = facing(ring, 0.2, -1)
  s.letters(f, f.length * 0.2, 15.8, 11, 'GRAND ORIENTAL HOTEL', '#2f5b3c', 0.5)
}

/** Long white hall behind a scalloped canopy, with the clock gable in the middle. */
export const fortStation: Landmark = (s, place) => {
  const ring = place.ring('hall'), WHITE = '#e4e3da', f = facing(ring, 0.1, -1), l = f.length
  s.walls([[0, ring], [6.2, ring]], { look: 'arched', color: '#d9d7c8', floor: 6.2 })
  s.hip(ring, 6.2, 3.4, { over: 0.6, hip: 0, color: '#a39d92', skin: 'sheet', wall: WHITE })
  // Canopy on iron posts: a deep board with the name over a scalloped valance.
  const out = 7.5
  s.use({ color: '#b5b1a5', skin: 'sheet' }).quad([MeshBuilder.at(f, -1, 6.4, -0.5), MeshBuilder.at(f, l + 1, 6.4, -0.5), MeshBuilder.at(f, l + 1, 5.7, out), MeshBuilder.at(f, -1, 5.7, out)], [f.nx * 0.09, 0.99, f.nz * 0.09], [[0, 0], [l, 0], [l, 8], [0, 8]])
  s.use({ color: '#c9c6ba' }).quad([MeshBuilder.at(f, -1, 6.2, -0.5), MeshBuilder.at(f, l + 1, 6.2, -0.5), MeshBuilder.at(f, l + 1, 5.5, out), MeshBuilder.at(f, -1, 5.5, out)], [0, -1, 0])
  s.use({ color: WHITE, skin: 'metal' }).box(f, -1, l + 1, 4.9, 7, out - 0.12, out + 0.06, 'b')
  const teeth = 28, points: [number, number][] = [[l + 1, 4.95], [-1, 4.95]]
  for (let i = 0; i < teeth; i++) for (let k = 0; k <= 4; k++) if (k || !i) points.push([-1 + ((i + k / 4) / teeth) * (l + 2), 4.3 + 0.55 * Math.sin((k / 4) * Math.PI)])
  s.gable(f, points.reverse(), { color: WHITE, skin: 'metal' }, out)
  for (let i = 0; i <= teeth / 2; i++) { const u = -0.6 + (i / (teeth / 2)) * (l + 1.2), [x, , z] = MeshBuilder.at(f, u, 0, out - 0.6); s.use({ color: '#d9d8d0', skin: 'metal' }).tube(x, z, 0.12, 0, 5.4, 8, false); s.beam([x, 4.3, z], [...MeshBuilder.at(f, u, 5.6, out - 2)] as Vec3, 0.1, 0.1, '#d9d8d0', 'metal') }
  s.letters(f, l * 0.36, 5.95, 30, 'FORT RAILWAY STATION', '#23272b', out + 0.12)
  // Clock gable.
  const m = l * 0.5, arc = Array.from({ length: 13 }, (_, k): [number, number] => { const a = (k / 12) * Math.PI; return [m + Math.cos(a) * 2.7, 12.4 + Math.sin(a) * 2.7] }), front = { ...f }, rear = facing(ring, -0.1, 1)
  for (const g of [front, rear]) {
    s.panel(g, m - 7, m + 7, 6, 9.6, -1.4, 0.3, { look: 'arched', color: WHITE, floor: 3.6 }).panel(g, m - 3.6, m + 3.6, 9.6, 12.4, -1.4, 0.3, { color: WHITE, skin: 'concrete' }).gable(g, arc, { color: WHITE, skin: 'concrete' }, 0.3)
    s.use({ color: WHITE }).box(g, m - 7.4, m + 7.4, 9.4, 9.9, -1.6, 0.7).box(g, m - 4, m + 4, 12.2, 12.6, -1.6, 0.7)
    s.pipe(arc.map(([u, y]) => MeshBuilder.at(g, u, y, -0.4)), 0.9, WHITE, 8)
    const c = MeshBuilder.at(g, m, 13.75, 0.42)
    dial(s, g, m, 13.75, 1, 0.42)
    s.pipe(Array.from({ length: 17 }, (_, k): Vec3 => { const a = (k / 16) * TAU; return [c[0] + g.tx * Math.cos(a), c[1] + Math.sin(a), c[2] + g.tz * Math.cos(a)] }), 0.15, '#6e6a60', 6)
    for (const k of [-6.4, 6.4]) { const [x, , z] = MeshBuilder.at(g, m + k, 0, -0.5); s.lathe(x, z, [[0.5, 9.9], [0.3, 10.6], [0.55, 11.2], [0.05, 12.2]], { color: WHITE }, 8) }
  }
}
