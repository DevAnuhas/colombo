/** Everything swept along a line: kerb stones, embankments, sea walls, bridge parapets, the beach slope, railway tracks. */
import { SKIN } from './styles'
import type { DecodedMesh } from '../tiles/format'
import { frame, MeshBuilder, type Vec3 } from './MeshBuilder'

/** Polyline in metres from the tile centre, as x, z pairs, with the road or water on the side its walls face. */
type Line = Float64Array
/** Cross-section: distance towards the road or water, height. Listed so that the outside is on the left. */
type Profile = [d: number, y: number][]

const STONE: [number, number, number] = [186, 186, 180]
const CONCRETE: [number, number, number] = [206, 203, 194]

function mitres(line: Line) {
  const n = line.length / 2, closed = n > 3 && Math.hypot(line[0] - line[n * 2 - 2], line[1] - line[n * 2 - 1]) < 0.03
  const seg = (i: number) => frame(line[i * 2], line[i * 2 + 1], line[i * 2 + 2], line[i * 2 + 3])
  return Array.from({ length: n }, (_, i) => {
    const a = i > 0 ? seg(i - 1) : closed ? seg(n - 2) : seg(0), b = i < n - 1 ? seg(i) : closed ? seg(0) : seg(n - 2)
    const k = 1 / Math.max(0.4, 1 + a.nx * b.nx + a.nz * b.nz), x = (a.nx + b.nx) * k, z = (a.nz + b.nz) * k, l = Math.hypot(x, z) || 1
    return { x, z, ux: x / l, uz: z / l }
  })
}

function sweep(m: MeshBuilder, line: Line, profile: Profile) {
  const n = line.length / 2, mitre = mitres(line)
  let v = 0
  for (let k = 0; k + 1 < profile.length; k++) {
    const [d0, y0] = profile[k], [d1, y1] = profile[k + 1], l = Math.hypot(d1 - d0, y1 - y0) || 1, nd = (y1 - y0) / l, ny = -(d1 - d0) / l
    let u = 0
    for (let i = 0; i + 1 < n; i++) {
      const f = frame(line[i * 2], line[i * 2 + 1], line[i * 2 + 2], line[i * 2 + 3])
      const [a, b, c, d] = [i, i + 1].flatMap((j) => {
        const x = line[j * 2], z = line[j * 2 + 1], t = mitre[j], round = t.ux * f.nx + t.uz * f.nz > 0.95 // gentle bends are smooth, corners are crisp
        const normal: Vec3 = round ? [t.ux * nd, ny, t.uz * nd] : [f.nx * nd, ny, f.nz * nd], along = u + (j - i) * f.length
        return [m.vert(x + t.x * d0, y0, z + t.z * d0, normal, along, v), m.vert(x + t.x * d1, y1, z + t.z * d1, normal, along, v + l)]
      })
      m.tri(a, b, c)
      m.tri(c, b, d)
      u += f.length
    }
    v += l
  }
}

/** Offset copy of a line, for railings set back from the edge. */
function shifted(line: Line, d: number): Line {
  const mitre = mitres(line)
  return Float64Array.from(line, (v, i) => v + (i % 2 ? mitre[i >> 1].z : mitre[i >> 1].x) * d)
}

function* stations(line: Line, spacing: number) {
  let owed = spacing / 2
  for (let i = 0; i + 3 < line.length; i += 2) {
    const f = frame(line[i], line[i + 1], line[i + 2], line[i + 3])
    for (; owed < f.length; owed += spacing) yield { ...f, x: f.x + f.tx * owed, z: f.z + f.tz * owed }
    owed -= f.length
  }
}

function railing(m: MeshBuilder, line: Line, base: number) {
  m.paint([226, 228, 226], SKIN.steel)
  const r = 0.028
  for (const y of [0.42, 0.7, 1.0]) sweep(m, line, [[r, base + y - r], [r, base + y + r], [-r, base + y + r], [-r, base + y - r]])
  for (const f of stations(line, 2.1)) m.box(f, -0.04, 0.04, base, base + 1.05, -0.04, 0.04, 'b')
}

/**
 * Bridge decks as seen from a distance and in the water: parapets with the edge of the slab, its underside, piers and
 * abutments. All of it is built level; the caller bends it.
 */
export function decks(m: MeshBuilder, lines: Partial<Record<string, Line[]>>, under?: DecodedMesh) {
  for (const line of lines.parapet ?? []) sweep(m.paint([224, 220, 208], SKIN.concrete), line,
    [[-0.4, -0.55], [0.02, -0.55], [0.02, -0.12], [0.2, -0.06], [0.2, 0.14], [0.05, 0.18], [0.05, 0.78], [0.12, 0.82], [0.12, 0.94], [-0.32, 0.94], [-0.32, 0.82], [-0.25, 0.78], [-0.25, 0.1]])
  for (const line of lines.guard ?? []) sweep(m.paint(CONCRETE, SKIN.concrete), line, [[-0.3, -0.55], [0.06, -0.55], [0.06, 0.2], [-0.24, 0.2], [-0.24, 0.1]])
  for (const line of lines.abutment ?? []) sweep(m.paint(STONE, SKIN.stone), line, [[0.35, -2.5], [0.02, -0.06]]) // ends below the road
  for (const [ax, az, bx, bz] of lines.pier ?? []) {
    const f = frame(ax, az, bx, bz), columns = Math.max(1, Math.round(f.length / 3.4))
    m.paint([196, 193, 184], SKIN.concrete).box(f, 0, f.length, -0.88, -0.5, -0.5, 0.5, 't')
    for (let i = 0; i < columns; i++) { const u = ((i + 0.5) / columns) * f.length; m.tube(f.x + f.tx * u, f.z + f.tz * u, 0.42, -2.5, -0.8, 10, false) }
  }
  if (!under) return
  m.paint([150, 147, 140], SKIN.concrete)
  const { pos, idx, scale } = under, first = Array.from({ length: pos.length / 4 }, (_, i) => m.vert(pos[i * 4] * scale, pos[i * 4 + 1] * scale, pos[i * 4 + 2] * scale, [0, -1, 0]))
  for (let i = 0; i < idx.length; i += 3) m.tri(first[idx[i]], first[idx[i + 2]], first[idx[i + 1]])
}

export function edges(m: MeshBuilder, lines: Partial<Record<string, Line[]>>) {
  m.seed = 0
  m.top = 0
  for (const line of lines.kerb ?? []) sweep(m.paint(CONCRETE, SKIN.kerb), line, [[0, -0.02], [0, 0.125], [-0.02, 0.145], [-0.2, 0.145]])
  for (const line of lines.lake ?? []) {
    sweep(m.paint(STONE, SKIN.stone), line, [[0.5, -2.5], [0.02, 0.1]])
    sweep(m.paint(CONCRETE, SKIN.concrete), line, [[0.1, 0.1], [0.1, 0.34], [-0.4, 0.34], [-0.4, 0.1]])
    railing(m, shifted(line, -0.16), 0.34)
  }
  for (const line of lines.seawall ?? []) {
    sweep(m.paint(STONE, SKIN.stone), line, [[0.9, -2.5], [0.05, 0.14]])
    sweep(m.paint([222, 216, 202], SKIN.concrete), line, [[0.16, 0.14], [0.16, 0.66], [0.1, 0.74], [-0.44, 0.74], [-0.5, 0.66], [-0.5, 0.1]])
  }
  for (const line of lines.quay ?? []) sweep(m.paint(CONCRETE, SKIN.concrete), line, [[0, -2.5], [0, 0.3], [-0.6, 0.3], [-0.6, 0.1]])
  for (const line of lines.parapet ?? []) {
    m.paint([224, 220, 208], SKIN.concrete)
    for (const f of stations(line, 4)) m.box(f, -0.24, 0.24, 0.1, 1.08, -0.4, 0.24, 'b')
    m.paint([226, 228, 226], SKIN.steel)
    sweep(m, shifted(line, -0.1), [[0.035, 1.06], [0.035, 1.12], [-0.035, 1.12], [-0.035, 1.06], [0.035, 1.06]])
    for (const f of stations(line, 2)) m.box(f, -0.03, 0.03, 0.93, 1.07, -0.13, -0.07, 'b')
  }
  for (const line of lines.guard ?? []) railing(m, shifted(line, -0.12), 0.2)
  for (const line of lines.beach ?? []) sweep(m.paint([255, 255, 255], SKIN.wetSand), line, [[16, -2.6], [8, -1.04], [3.5, -0.32], [0, 0.12]])
  for (const line of lines.rails ?? []) {
    for (const side of [-0.838, 0.838]) {
      m.paint([128, 112, 98], SKIN.rail)
      sweep(m, line, [[side + 0.04, 0], [side + 0.04, 0.09], [side - 0.04, 0.09], [side - 0.04, 0]])
    }
    m.paint([118, 108, 96], SKIN.concrete)
    for (const f of stations(line, 0.68)) m.box(f, -0.12, 0.12, 0, 0.035, -1.3, 1.3, 'kb')
  }
}
