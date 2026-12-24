/** Colombo Lotus Tower, 351 m: a green stalk on a round glass hall, a closed bud of 32 petals and a concrete and steel mast. */
import { circle, lerp, TAU, type Landmark, type Ring, type Site, type Vec3 } from './site'

/** Straight lines between height and value pairs. */
const profile = (rows: [y: number, v: number][]) => (y: number) => {
  for (let i = 0; i + 1 < rows.length; i++) if (y <= rows[i + 1][0]) return lerp(rows[i][1], rows[i + 1][1], Math.max(0, (y - rows[i][0]) / (rows[i + 1][0] - rows[i][0])))
  return rows.at(-1)![1]
}
const STALK = profile([[19, 12.7], [26, 11.8], [43, 10.6], [67, 9.1], [91, 8.2], [130, 7.7], [199, 7.6]])
/** The bud, and past 246 m the line its free-standing petal tips follow. */
const BUD = profile([[196, 7.7], [199, 8.4], [205, 9.5], [209.7, 11], [214.6, 13], [219.5, 15.8], [224, 17.6], [229, 18.5], [234, 18.8], [241, 18.3], [247, 17.2], [252, 15.9]])
const CONE = profile([[247, 15.6], [255.2, 9.3]])
/** Half the width of a petal, as a share of the space for it, from its lower tip to its upper one. */
const LEAF = profile([[0, 0], [0.08, 0.3], [0.19, 0.72], [0.31, 1], [0.42, 0.93], [0.56, 0.75], [0.76, 0.47], [0.92, 0.2], [1, 0]])
const WHITE = '#e4e6e5'
const blend = (a: string, b: string, t: number) => '#' + [1, 3, 5].map((i) => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), t)).toString(16).padStart(2, '0')).join('')

export const lotusTower: Landmark = (s, { at: [x, z] }) => {
  const round = (r: number, sides = 64): Ring => circle(x, z, r, sides)
  const polar = (a: number, r: number, y: number): Vec3 => [x + Math.cos(a) * r, y, z + Math.sin(a) * r]

  // Hall: two bands of navy glass that lean out, a crown of scalloped shells and the terrace.
  const glass = { look: 'hall', color: '#2a3036', floor: 4.2 } as const
  s.walls([[0, round(39.2)], [8.7, round(40.2)]], glass)
  s.hoop(round(40.2), 0.45, 0.4, 8.6, 9.3, '#c9c4b8')
  s.walls([[9.3, round(40.0)], [16.9, round(41.4)]], glass)
  s.hoop(round(41.4), 0.5, 0.6, 16.8, 17.5, WHITE)
  s.lid(round(42), 17.5, '#c2beb4')
  s.walls([[17.5, round(35)], [18.5, round(35)]], { color: '#b9b5aa' }).lid(round(35), 18.5, '#bdb9ae')
  for (let i = 0; i < 48; i++) {
    const a = ((i + 0.5) / 48) * TAU, w = (0.5 / 48) * TAU, bits = 6
    const rows = [0, 0.4, 0.75, 1].map((v) => Array.from({ length: bits + 1 }, (_, k) => {
      const t = (k / bits) * 2 - 1, top = 3.4 * Math.sqrt(1 - 0.72 * t * t)
      return polar(a + t * w * (0.9 + 0.1 * v), 42 + 0.8 * v * v + 0.5 * (1 - t * t), 17.1 + top * v)
    }))
    s.sheet(rows, { color: '#efede6', skin: 'metal' }, 3, 17, 20.5, true)
  }
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.25) / 24) * TAU, [px, , pz] = polar(a, 38.4, 0)
    s.use({ color: '#8d9091', skin: 'metal' }).tube(px, pz, 0.09, 17.5, 22.3, 6, false)
    s.use({ color: '#f4f6ff', skin: 'lamp' }).tube(px, pz, 0.34, 22.3, 22.75, 8)
  }
  for (const [a, r, w, d, h] of [[0.5, 27, 9, 6, 3.4], [2.2, 25, 7, 5, 2.8], [3.6, 28, 10, 6, 3.2], [5.1, 26, 6, 6, 3.9]]) { const [px, , pz] = polar(a, r, 0); s.block(px, pz, w, d, 18.4, 18.5 + h, a, '#d6d3c9', 'blank') }
  // Lift tower and porches.
  { const a = 1.18, [px, , pz] = polar(a, 43.4, 0); s.block(px, pz, 7.4, 4.6, 0, 24.5, a + Math.PI / 2, '#a9a6bb', 'metal'); s.solid([[px - 3, pz - 3], [px + 3, pz - 3], [px + 3, pz + 3], [px - 3, pz + 3]]) }
  for (const a of [2.35, -0.8, 4.0]) {
    const [px, , pz] = polar(a, 45, 0)
    s.block(px, pz, 17, 9.5, 5.2, 6.1, a + Math.PI / 2, '#dfdcd2', 'metal')
    for (const k of [-1, 1]) { const [qx, , qz] = polar(a + k * 0.16, 48.6, 0); s.use({ color: '#cfccc2' }).tube(qx, qz, 0.35, 0, 5.2, 10, false) }
  }

  // Stalk: eight soft ribs, a few small windows, two rings to walk around.
  const ribbed = (y: number): Ring => Array.from({ length: 64 }, (_, k) => {
    const a = (k / 64) * TAU, r = STALK(y) * (0.965 + (y < 90 ? lerp(0.075, 0.04, (y - 18) / 72) : 0.04) * Math.abs(Math.cos(a * 4)) ** 0.6)
    return [x + Math.cos(a) * r, z + Math.sin(a) * r]
  })
  for (const [y0, y1, color] of [[18, 43, '#43a57a'], [43, 91, '#429f76'], [91, 145, '#439a78'], [145, 197, '#4b9780']] as const) {
    const levels = Array.from({ length: 7 }, (_, i) => lerp(y0, y1, i / 6))
    s.walls(levels.map((y) => [y, ribbed(y)]), { look: 'stalk', color, floor: 6, soft: true })
  }
  for (const y of [188.4, 196.6]) {
    s.hoop(round(7.6, 40), 2.1, 0.2, y, y + 0.55, '#8fb8a4')
    s.railing(round(9.6, 40), y + 0.55, 1.15, '#a9c4b6', 1.6)
  }

  // Bud. The green cup shows below and between the lowest petals, the violet drum between the tips of the upper ones.
  const drum = (y0: number, y1: number, steps: number, less: number, c: Parameters<Site['walls']>[1]) =>
    s.walls(Array.from({ length: steps + 1 }, (_, i) => { const y = lerp(y0, y1, i / steps); return [y, round(BUD(y) - less)] }), { soft: true, floor: 1.55, ...c })
  drum(197, 221, 12, 0, { look: 'calyx', color: '#1c6b50' })
  drum(221, 246.6, 10, 0.35, { look: 'petal', color: '#83439a' })
  s.walls([[246.6, round(16.95)], [247.9, round(16.7)]], { skin: 'glass', color: '#9db6cc' })
  s.lid(round(16.8), 247.2, '#6d6a66')
  s.walls([[247.2, round(CONE(247.2))], [255.2, round(CONE(255.2))]], { look: 'louvres', color: '#a39f9a', soft: true })

  const petal = (turn: number, low: number, tip: number, tint: [string, string], line: (y: number) => number, lift: [number, number], free = false) => {
    const rows = 14, wide = 10
    const place = (v: number, k: number): Vec3 => {
      const y = lerp(low, tip, v), h = (TAU / 16) * LEAF(v) * 0.985
      return polar(turn + k * h, line(y) + lerp(lift[0], lift[1], v) - 0.25 * k * k * (1 - v), y)
    }
    const at = Array.from({ length: rows + 1 }, (_, i) => i / rows)
    // The glass turns from wine red to violet on the way up.
    for (let i = 0; i < rows; i += 2)
      s.sheet(at.slice(i, i + 3).map((v) => Array.from({ length: wide + 1 }, (_, k) => place(v, (k / wide) * 2 - 1))), { look: 'petal', color: blend(...tint, (i + 1) / rows), floor: 1.55 }, 14.5, low - (low % 1.55), low - (low % 1.55) + 1.55, free)
    // Pink frame along both edges, standing off the glass behind it.
    s.use({ color: '#b05a92', skin: 'steel' })
    for (const k of [-1, 1]) for (let i = 0; i < rows; i++) {
      const [a, b] = [at[i], at[i + 1]], out = (v: number, d: number, e: number): Vec3 => { const p = place(v, k), y = p[1], r = Math.hypot(p[0] - x, p[2] - z), t = Math.atan2(p[2] - z, p[0] - x) + (k * e) / r; return polar(t, r + d, y) }
      const mid = Math.atan2(place(a, k)[2] - z, place(a, k)[0] - x), n: Vec3 = [Math.cos(mid + k), 0, Math.sin(mid + k)]
      s.quad([out(a, 0.12, -0.12), out(b, 0.12, -0.12), out(b, -0.55, 0.5), out(a, -0.55, 0.5)], n)
      if (free) s.quad([out(a, 0.12, -0.12), out(b, 0.12, -0.12), out(b, -0.4, -0.1), out(a, -0.4, -0.1)], [-n[0], 0, -n[2]])
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, b = a + TAU / 16
    petal(b, 243.5, 255.6, ['#7a3f98', '#8a48a4'], CONE, [0.35, 0.4])
    petal(a, 226, 251.2, ['#8a3a76', '#a2589f'], BUD, [0.1, 0.7], true)
    petal(b, 217.5, 243, ['#651a34', '#a34a80'], BUD, [0.25, 1.05])
    petal(a, 212.6, 232.6, ['#5a1420', '#86284a'], BUD, [0.2, 1.75])
  }

  // Tower house and mast.
  s.walls([[254.6, round(9.1, 48)], [260, round(9.1, 48)]], { look: 'gilded', color: WHITE }).lid(round(9.1, 48), 260, '#cfcfca')
  s.fins(round(9.1, 48), 1.3, 0.07, 0.03, 254.8, 260, '#aeb3b5', 'metal').hoop(round(9.1, 48), 0.06, 0.1, 257.3, 257.45, '#aeb3b5')
  s.railing(round(8.9, 48), 260, 1.2)
  s.walls([[260, round(7.35, 48)], [266.4, round(7.35, 48)]], { look: 'gilded', color: WHITE }).lid(round(7.35, 48), 266.4, '#cfcfca')
  s.railing(round(7.2, 48), 266.4, 1.2)
  const square = (w: number): Ring => circle(x, z, w / Math.SQRT2, 4, Math.PI / 4), octagon = (w: number): Ring => circle(x, z, w / 2, 8, Math.PI / 8)
  s.walls([[266.4, square(5.9)], [290, square(4.6)]], { look: 'gilded', color: '#c9c1b2' })
  for (const [y, w, h] of [[290, 7.2, 0.9], [321, 4.6, 0.6], [339, 3.1, 0.5], [346, 1.7, 0.4]]) {
    s.walls([[y - h, square(w * 0.72)], [y, square(w)]], { color: '#d0cec6' }).walls([[y, square(w)], [y + 0.3, square(w)]], { color: '#d0cec6' }).lid(square(w), y + 0.3, '#d0cec6')
    if (w > 2) s.railing(square(w), y + 0.3, 1.1, '#d5d8d8', 1.2)
  }
  s.walls([[290, octagon(3.5)], [321, octagon(2.9)]], { look: 'gilded', color: '#d5d7da' })
  s.walls([[321, octagon(2.2)], [339, octagon(1.8)]], { look: 'gilded', color: '#dcdee0' })
  s.walls([[339, octagon(1.1)], [346, octagon(0.9)]], { skin: 'metal', color: '#dcdee0' })
  s.walls([[346, octagon(0.6)], [351.5, octagon(0.12)]], { skin: 'metal', color: '#dcdee0' })
}
