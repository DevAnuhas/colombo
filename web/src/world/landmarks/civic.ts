/** Public buildings away from Fort: Town Hall, Supreme Court and Sambodhi Chaithya. */
import { circle, edge, facing, lerp, middle, rect, scaled, TAU, type Landmark, type P2, type Vec3 } from './site'
import { MeshBuilder } from '../../kit/MeshBuilder'

export const townHall: Landmark = (s, place) => {
  const WHITE = '#eceae2', ring = place.ring('wings'), [x, z] = middle(place.ring('block')), turn = Math.atan2(247 - 187.5, 2123 - 2047.3)
  s.walls([[0, ring], [13, ring]], { look: 'sash', color: WHITE, floor: 6.5 }).lid(ring, 13, '#c9c6bb').hoop(ring, 0.9, 0.3, 11.6, 12.2, WHITE).hoop(ring, 0.5, 0.2, 0, 1.2, WHITE)
  s.balustrade(ring, 13, WHITE, 1.2)
  // Rows of columns along the two long fronts, a portico of six in the middle of each.
  for (const [nx, nz] of [[0.62, -0.78], [-0.62, 0.78]]) {
    const f = facing(ring, nx, nz), m = f.length / 2
    s.columns(f, 6, f.length - 6, 5.2, 0.55, 1.2, 11.6, 1.3, WHITE).use({ color: WHITE }).box(f, 4.6, f.length - 4.6, 11.6, 13.4, 0, 2.3, 'k').box(f, 4.6, f.length - 4.6, 0, 1.2, 0, 2.3, 'k')
    s.panel(f, m - 13, m + 13, 0, 17.4, -8, 0.6, { look: 'sash', color: WHITE, floor: 5.8 }).columns(f, m - 11.6, m + 11.6, 4.64, 0.85, 2, 14.4, 5.6, WHITE)
    s.use({ color: WHITE }).box(f, m - 13, m + 13, 14.4, 17.4, 0.6, 7, 'k').box(f, m - 13.6, m + 13.6, 17.2, 17.9, -8, 7.6, 'k').box(f, m - 10, m + 10, 17.9, 19.6, -6, 5.4, 'k').box(f, m - 13, m + 13, 0, 2, 0.6, 7, 'kb')
    const far = { ...f, x: f.x + f.nx * 7, z: f.z + f.nz * 7 }
    s.steps(far, m - 12, m + 12, 2, 4, '#d9d6cb')
    const c = [[-13, 0], [13, 0], [13, 11], [-13, 11]].map(([u, d]): P2 => { const p = MeshBuilder.at(f, m + u, 0, d); return [p[0], p[2]] })
    s.solid(c)
  }
  // Drum, ribbed dome and lantern on a stepped square.
  const sq = (w: number) => rect(x, z, w, w, turn)
  s.mass(sq(25), 13, 19.4, { look: 'sash', color: WHITE, floor: 6.4 }, { roof: '#d3d0c5' }).hoop(sq(25), 0.7, 0.3, 18.8, 19.6, WHITE).mass(sq(19), 19.4, 23, { color: WHITE }, { roof: '#dbd8cd', rim: 0.8 })
  s.lathe(x, z, [[7.6, 23], [7.6, 24.4], [6.4, 24.4], [6.4, 30.6]], { color: WHITE, soft: false }, 40).walls([[24.4, circle(x, z, 6.45, 40)], [30.4, circle(x, z, 6.45, 40)]], { look: 'arched', color: WHITE, floor: 6 })
  const drum = circle(x, z, 7.6, 40)
  s.use({ color: WHITE })
  for (const { f } of s.stations(drum, (TAU * 7.6) / 20)) { const p = MeshBuilder.at(f, 0, 0, -0.3); s.tube(p[0], p[2], 0.34, 24.4, 30.4, 8, false) }
  s.hoop(drum, 0.5, 1.4, 30.3, 31.6, WHITE)
  const dome = Array.from({ length: 13 }, (_, i): [number, number] => { const a = (i / 12) * (Math.PI / 2) * 0.94; return [Math.cos(a) * 7, 31.6 + Math.sin(a) * 8.4] })
  s.lathe(x, z, dome, { color: '#eeece4' }, 40)
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; s.pipe(dome.map(([r, y]): Vec3 => [x + Math.cos(a) * r, y, z + Math.sin(a) * r]), 0.16, '#dcd9ce', 5, 'concrete') }
  s.lathe(x, z, [[1.5, 39.6], [1.5, 40.4], [1, 40.4], [1, 43.4], [1.4, 43.6], [1, 44.6], [0.3, 45.6], [0.1, 48.4]], { color: WHITE, soft: false }, 14)
}

/** Six-sided hall under two tiers of sweeping red roof. */
export const supremeCourt: Landmark = (s, place) => {
  const WHITE = '#e6e3d9', RED = '#83443a', ring = place.ring('wings'), x = 1806, z = -921
  s.mass(ring, 0, 9.5, { look: 'punched', color: WHITE, floor: 4.7 }, { roof: '#b9b4a8' })
  s.hoop(ring, 0.8, 0.2, 4.3, 5, WHITE)
  const six = (r: number, turn = 0.26) => circle(x, z, r, 6, turn), roof = (rows: [number, number][]) => {
    for (let i = 0; i + 1 < rows.length; i++) s.walls([[rows[i][1], six(rows[i][0])], [rows[i + 1][1], six(rows[i + 1][0])]], { color: RED, skin: 'tile' })
    for (const k of [0, 1, 2, 3, 4, 5]) s.pipe(rows.map(([r, y]): Vec3 => { const p = six(r)[k]; return [p[0], y + 0.15, p[1]] }), 0.28, WHITE, 6, 'concrete')
  }
  s.walls([[9.5, six(27)], [28, six(27)]], { look: 'room', color: WHITE, floor: 3.7 })
  // Corner bays of dark glass that widen towards the eaves.
  for (let i = 0; i < 6; i++) { const f = edge(six(27.4), i); s.panel(f, -0.2, 7, 11, 27.4, -1, 1.1, { look: 'darkGlass', color: '#5c5348', floor: 4 }, WHITE).panel(f, f.length - 7, f.length + 0.2, 11, 27.4, -1, 1.1, { look: 'darkGlass', color: '#5c5348', floor: 4 }, WHITE) }
  s.fins(six(27), 3.4, 0.4, 1.4, 11, 27.6, WHITE)
  s.lid(six(32.5), 28, WHITE, 'concrete', true).hoop(six(32.5), 0.1, 0.4, 27.8, 28.8, WHITE)
  roof([[32.6, 28.8], [26, 30.8], [20, 33.6], [15.5, 36.8]])
  s.walls([[36, six(15)], [41, six(15)]], { look: 'arcade', color: WHITE, floor: 5 })
  s.lid(six(19), 41, WHITE, 'concrete', true).hoop(six(19), 0.1, 0.4, 40.8, 41.6, WHITE)
  roof([[19.1, 41.6], [13, 43.6], [8.4, 47], [5, 52], [3, 58.5], [2.4, 64]])
  s.lathe(x, z, [[2.2, 64], [1.4, 65], [0.3, 65.4], [0.1, 69]], { color: '#d9b44a', skin: 'steel' }, 10)
}

/** White stupa on a platform held up by crossed parabolic arches over the harbour road. */
export const sambodhi: Landmark = (s, place) => {
  const [x, z] = place.at, YELLOW = '#d9b558', WHITE = '#f0eee6', deck = 32
  for (const turn of [Math.PI / 4, -Math.PI / 4]) for (const k of [-1, 1]) {
    const dx = Math.cos(turn), dz = Math.sin(turn), line = Array.from({ length: 17 }, (_, i): Vec3 => { const t = (i / 16) * 2 - 1; return [x + dx * t * 19 - dz * k * 4.6 * (1 - 0.5 * (1 - t * t)), (1 - t * t) * 30.5, z + dz * t * 19 + dx * k * 4.6 * (1 - 0.5 * (1 - t * t))] })
    for (let i = 0; i + 1 < line.length; i++) s.beam(line[i], line[i + 1], 1.5, 1.9, YELLOW)
  }
  for (const [px, pz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) s.solid(rect(x + px * 13.4, z + pz * 13.4, 5, 5, Math.PI / 4))
  const disc = (r: number, n = 40) => circle(x, z, r, n)
  s.walls([[29.6, disc(6)], [deck, disc(12.6)]], { color: YELLOW, soft: true }).walls([[deck, disc(12.8)], [deck + 0.9, disc(12.8)]], { color: WHITE }).lid(disc(12.8), deck + 0.9, '#e4e1d6').balustrade(disc(12.5), deck + 0.9, WHITE, 1.1)
  // The dome is a hall with windows; bubble shape, square top and ringed spire.
  s.lathe(x, z, [[9.6, deck + 0.9], [9.6, deck + 1.9], [9.2, deck + 2], [9.4, deck + 5], [9.0, deck + 8], [7.8, deck + 10.8], [5.6, deck + 13], [2.6, deck + 14.2], [0.6, deck + 14.4]], { color: WHITE }, 40)
  s.walls([[deck + 2.6, disc(9.52)], [deck + 5, disc(9.62)]], { look: 'square', color: WHITE, floor: 2.4 })
  s.block(x, z, 4.2, 4.2, deck + 13.8, deck + 16.6, Math.PI / 4, WHITE).hoop(rect(x, z, 4.2, 4.2, Math.PI / 4), 0.35, 0.1, deck + 16.2, deck + 16.8, WHITE)
  s.lathe(x, z, Array.from({ length: 15 }, (_, i): [number, number] => [lerp(1.5, 0.18, i / 14) * (i % 2 ? 1 : 0.86), deck + 16.8 + i * 0.78]), { color: '#ece9df' }, 14)
  s.lathe(x, z, [[0.2, deck + 27.6], [0.32, deck + 28.4], [0.02, deck + 30.2]], { color: '#dcb13f', skin: 'steel' }, 10)
  // Stair tower and footbridge.
  const stairs = place.ring('stairs'), bridge = place.ring('bridge')
  s.walls([[0, stairs], [40, stairs]], { look: 'punched', color: WHITE, floor: 3.4 }).lid(stairs, 40, '#c9c6bb').hoop(stairs, 0.7, 0.2, 39.6, 40.8, YELLOW)
  const far = scaled(bridge, 1.15)
  s.walls([[deck, far], [deck + 0.9, far]], { color: WHITE }).lid(far, deck, WHITE, 'concrete', true).lid(far, deck + 0.9, '#d9d6cb').railing(far, deck + 0.9, 1.1, '#d8d4c4', 1.4)
}
