/** Growable vertex buffers in the tile vertex format: quantised position, normal, colour, two free channels. */
import type { DecodedMesh } from '../tiles/format'

export type Vec3 = [number, number, number]
export type Rgb = [number, number, number]

/** A wall edge as a local frame: u runs along it, d points out of the building. */
export interface Frame { x: number; z: number; tx: number; tz: number; nx: number; nz: number; length: number }

export function frame(ax: number, az: number, bx: number, bz: number): Frame {
  const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz) || 1e-6
  return { x: ax, z: az, tx: dx / length, tz: dz / length, nx: dz / length, nz: -dx / length, length }
}

const FIELD_STEP = 2, RISE_UNIT = 1 / 200 // metres between samples and per step, as in the pipeline
const AFLOAT = -0.9 // metres; whatever is lower stands on the lake bed and stays there

/** Metres a raster of `n` by `n` samples lifts the point u, v, which counts samples. */
export function riseAt(rise: Uint8Array, n: number, u: number, v: number) {
  const i = Math.min(n - 2, Math.max(0, Math.floor(u))), j = Math.min(n - 2, Math.max(0, Math.floor(v))), f = u - i, g = v - j, at = j * n + i
  return ((rise[at] * (1 - f) + rise[at + 1] * f) * (1 - g) + (rise[at + n] * (1 - f) + rise[at + n + 1] * f) * g) * RISE_UNIT
}

/** Bend flat ground, and what stands on it, over the bridges of a tile. */
export function bend(pos: Int16Array, q: number, rise: Uint8Array) {
  const n = Math.sqrt(rise.length), half = (n - 1) / 2
  for (let i = 0; i < pos.length; i += 4)
    if (pos[i + 1] * q > AFLOAT) pos[i + 1] += Math.round(riseAt(rise, n, (pos[i] * q) / FIELD_STEP + half, (pos[i + 2] * q) / FIELD_STEP + half) / q)
}

const grow = <T extends Int16Array | Int8Array | Uint8Array | Uint16Array | Uint32Array>(a: T, size: number): T => {
  const next = new (a.constructor as new (n: number) => T)(size)
  next.set(a)
  return next
}

export class MeshBuilder {
  /** State stamped on every vertex. */
  rgb: Rgb = [255, 255, 255]
  code = 0
  seed = 0
  top = 0
  a = 0
  b = 0

  private count = 0
  private indices = 0
  private pos = new Int16Array(4096)
  private nrm = new Int8Array(4096)
  private col = new Uint8Array(4096)
  private uv = new Uint16Array(4096)
  private idx = new Uint32Array(6144)

  constructor(private readonly q: number) {}

  paint(rgb: Rgb, code: number, a = 0, b = 0) {
    this.rgb = rgb
    this.code = code
    this.a = a
    this.b = b
    return this
  }

  vert(x: number, y: number, z: number, n: Vec3, u = 0, v = 0) {
    const i = this.count++, at = i * 4, q = this.q
    if (at + 4 > this.pos.length) {
      this.pos = grow(this.pos, at * 2)
      this.nrm = grow(this.nrm, at * 2)
      this.col = grow(this.col, at * 2)
      this.uv = grow(this.uv, at * 2)
    }
    this.pos[at] = Math.round(x / q)
    this.pos[at + 1] = Math.round(y / q)
    this.pos[at + 2] = Math.round(z / q)
    this.pos[at + 3] = Math.round(this.top / q)
    this.nrm[at] = Math.round(n[0] * 127)
    this.nrm[at + 1] = Math.round(n[1] * 127)
    this.nrm[at + 2] = Math.round(n[2] * 127)
    this.nrm[at + 3] = this.seed >> 1
    this.col[at] = this.rgb[0]
    this.col[at + 1] = this.rgb[1]
    this.col[at + 2] = this.rgb[2]
    this.col[at + 3] = this.code
    this.uv[at] = Math.round(u / 0.02)
    this.uv[at + 1] = Math.round(v / 0.02)
    this.uv[at + 2] = this.a
    this.uv[at + 3] = this.b
    return i
  }

  tri(a: number, b: number, c: number) {
    if (this.indices + 3 > this.idx.length) this.idx = grow(this.idx, this.indices * 2)
    this.idx[this.indices++] = a
    this.idx[this.indices++] = b
    this.idx[this.indices++] = c
  }

  /** Four corners in order around the face; wound here to face the normal. `uv` gives one pair per corner. */
  quad(p: [Vec3, Vec3, Vec3, Vec3], n: Vec3, uv?: [number, number][]) {
    const [a, b, , d] = p
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2]
    const v = p.map((c, k) => this.vert(c[0], c[1], c[2], n, uv?.[k][0], uv?.[k][1]))
    if (facing >= 0) { this.tri(v[0], v[1], v[2]); this.tri(v[0], v[2], v[3]) }
    else { this.tri(v[0], v[2], v[1]); this.tri(v[0], v[3], v[2]) }
  }

  triangle(p: [Vec3, Vec3, Vec3], n: Vec3, uv?: [number, number][]) {
    const [a, b, c] = p
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2]
    const v = p.map((e, k) => this.vert(e[0], e[1], e[2], n, uv?.[k][0], uv?.[k][1]))
    if (facing >= 0) this.tri(v[0], v[1], v[2])
    else this.tri(v[0], v[2], v[1])
  }

  /** Point on a wall frame: u along, y up, d out from the wall. */
  static at(f: Frame, u: number, y: number, d: number): Vec3 {
    return [f.x + f.tx * u + f.nx * d, y, f.z + f.tz * u + f.nz * d]
  }

  /** Box standing out from a wall. `skip` drops faces nobody can see: f(ront) t(op) b(ottom) s(ides) k (back). */
  box(f: Frame, u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, skip = 'k') {
    if (u1 - u0 < 0.02 || y1 - y0 < 0.02 || d1 - d0 < 0.02) return this
    const P = (u: number, y: number, d: number) => MeshBuilder.at(f, u, y, d)
    const w = u1 - u0, h = y1 - y0, out: Vec3 = [f.nx, 0, f.nz]
    if (!skip.includes('f')) this.quad([P(u0, y0, d1), P(u1, y0, d1), P(u1, y1, d1), P(u0, y1, d1)], out, [[0, 0], [w, 0], [w, h], [0, h]])
    if (!skip.includes('k')) this.quad([P(u0, y0, d0), P(u1, y0, d0), P(u1, y1, d0), P(u0, y1, d0)], [-f.nx, 0, -f.nz], [[w, 0], [0, 0], [0, h], [w, h]])
    if (!skip.includes('t')) this.quad([P(u0, y1, d0), P(u1, y1, d0), P(u1, y1, d1), P(u0, y1, d1)], [0, 1, 0])
    if (!skip.includes('b')) this.quad([P(u0, y0, d0), P(u1, y0, d0), P(u1, y0, d1), P(u0, y0, d1)], [0, -1, 0])
    if (!skip.includes('s')) {
      this.quad([P(u0, y0, d0), P(u0, y0, d1), P(u0, y1, d1), P(u0, y1, d0)], [-f.tx, 0, -f.tz])
      this.quad([P(u1, y0, d0), P(u1, y0, d1), P(u1, y1, d1), P(u1, y1, d0)], [f.tx, 0, f.tz])
    }
    return this
  }

  /** Upright cylinder with a lid; `flat` keeps the lid off for posts. */
  tube(x: number, z: number, r: number, y0: number, y1: number, sides = 10, lid = true) {
    for (let k = 0; k < sides; k++) {
      const p = (k / sides) * 2 * Math.PI, s = ((k + 1) / sides) * 2 * Math.PI
      const ax = Math.cos(p), az = Math.sin(p), bx = Math.cos(s), bz = Math.sin(s)
      const v = [
        this.vert(x + ax * r, y0, z + az * r, [ax, 0, az]), this.vert(x + bx * r, y0, z + bz * r, [bx, 0, bz]),
        this.vert(x + bx * r, y1, z + bz * r, [bx, 0, bz]), this.vert(x + ax * r, y1, z + az * r, [ax, 0, az]),
      ]
      this.tri(v[0], v[2], v[1])
      this.tri(v[0], v[3], v[2])
      if (lid) this.triangle([[x, y1, z], [x + ax * r, y1, z + az * r], [x + bx * r, y1, z + bz * r]], [0, 1, 0])
    }
  }

  /** Everything built so far. */
  bend(rise: Uint8Array) { bend(this.pos.subarray(0, this.count * 4), this.q, rise) }

  get empty() { return this.indices === 0 }

  finish(): DecodedMesh {
    const n = this.count * 4, wide = this.count > 65535, idx = this.idx.subarray(0, this.indices)
    const pos = this.pos.slice(0, n)
    return {
      scale: this.q, pos, sphere: sphereOf(pos),
      nrm: this.nrm.slice(0, n), col: this.col.slice(0, n), uv: this.uv.slice(0, n),
      idx: wide ? idx.slice() : new Uint16Array(idx),
    }
  }
}

export function sphereOf(pos: Int16Array): [number, number, number, number] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pos.length; i += 4)
    for (let k = 0; k < 3; k++) {
      if (pos[i + k] < lo[k]) lo[k] = pos[i + k]
      if (pos[i + k] > hi[k]) hi[k] = pos[i + k]
    }
  const half = lo.map((v, k) => (hi[k] - v) / 2)
  return [lo[0] + half[0], lo[1] + half[1], lo[2] + half[2], Math.hypot(...half)]
}
