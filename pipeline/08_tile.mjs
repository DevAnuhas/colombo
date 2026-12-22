// Turn footprints and surfaces into meshes and pack them: earcut -> quantise -> meshopt -> deflate.
//
// File layout (after inflating): u32 magic, u32 header length, JSON header, padding to 4, payload.
// The header lists each mesh's streams as [offset, length] into the payload:
//   pos  i16 x4  x, y, z in `q` metre units from the tile centre; w = building top, for facade shading
//   nrm  i8  x4  normal; w = per-building seed
//   col  u8  x4  sRGB; a = facade style or ground class
//   uv   u16 x2  metres along the wall and wall length, in `q` units (buildings only)
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import earcut from 'earcut'
import { deflateSync } from 'fflate'
import { MeshoptEncoder } from 'meshoptimizer/encoder'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}web/public/tiles/`
const { buildings, ...stats } = JSON.parse(readFileSync(`${root}data/work/buildings.json`))
const ground = JSON.parse(readFileSync(`${root}data/work/ground.json`))

const TILE = 250, GRID_X0 = -780, GRID_Z0 = -1665, GRID_N = 12
const MAGIC = 0x31544c43 // "CLT1"
const Q = 0.02 // 2 cm steps, +-655 m reach
const WATER_Y = -1, BED_Y = -2.5
// Tall buildings are drawn from base.bin only, so the skyline survives when its tiles are not loaded.
const TALL = 45

// Alpha doubles as the ground class; keep in sync with web/src/world/materials.ts.
const GROUND = {
  road: ['#4a4b4e', 10], rail: ['#7d7263', 11], path: ['#b3a690', 12], sidewalk: ['#a8a49b', 13],
  sand: ['#d8c69c', 14], grass: ['#74854f', 15], land: ['#a39c8a', 16],
}
const QUAY = [[128, 122, 110], 17]
const MARK = [[226, 224, 214], 0]
const WATER = { sea: [[34, 88, 100], 0], lake: [[74, 102, 74], 0] }
const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

class Mesh {
  constructor(ox, oz, q = Q) {
    Object.assign(this, { ox, oz, q, pos: [], nrm: [], col: [], uv: [], idx: [] })
  }
  vert(x, y, z, n, rgb, a, seed = 0, top = 0, u = 0, len = 0) {
    const p = [x - this.ox, y, z - this.oz].map((v) => Math.round(v / this.q))
    if (p.some((v) => Math.abs(v) > 32767)) throw new Error(`vertex out of quantisation range at ${x},${y},${z}`)
    this.pos.push(...p, Math.round(top / this.q))
    this.nrm.push(...n.map((v) => Math.round(v * 127)), Math.min(seed, 127))
    this.col.push(...rgb, a)
    this.uv.push(Math.round(u / this.q), Math.round(len / this.q))
    return this.pos.length / 4 - 1
  }
  // Adds a triangle wound to face its own normals, whatever order the source ring had.
  tri(a, b, c) {
    const p = (i) => this.pos.slice(i * 4, i * 4 + 3)
    const [A, B, C] = [p(a), p(b), p(c)]
    const u = B.map((v, i) => v - A[i]), v = C.map((w, i) => w - A[i])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const facing = n[0] * this.nrm[a * 4] + n[1] * this.nrm[a * 4 + 1] + n[2] * this.nrm[a * 4 + 2]
    if (facing === 0) return // collapsed by quantisation
    this.idx.push(a, ...(facing > 0 ? [b, c] : [c, b]))
  }
  // Flat polygon with holes at height y; dir 1 faces up, -1 faces down.
  cap(rings, y, dir, rgb, a, seed, top) {
    const flat = [], holes = []
    for (const r of rings) {
      if (flat.length) holes.push(flat.length / 2)
      for (const [x, z] of r) flat.push(x, z)
    }
    const at = []
    for (let i = 0; i < flat.length; i += 2) at.push(this.vert(flat[i], y, flat[i + 1], [0, dir, 0], rgb, a, seed, top))
    const t = earcut(flat, holes)
    for (let i = 0; i < t.length; i += 3) this.tri(at[t[i]], at[t[i + 1]], at[t[i + 2]])
  }
  // Vertical quad under a -> b, facing the right-hand side of travel (x east, z south).
  wall(a, b, y0, y1, rgb, style, seed, top) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz)
    if (len < 0.05) return
    const n = [dz / len, 0, -dx / len]
    const v = [[a, y0, 0], [b, y0, len], [b, y1, len], [a, y1, 0]]
      .map(([p, y, u]) => this.vert(p[0], y, p[1], n, rgb, style, seed, top, u, len))
    this.tri(v[0], v[1], v[2])
    this.tri(v[0], v[2], v[3])
  }
  // Extrude rings; exteriors must run counter-clockwise in (x, z) and holes clockwise.
  solid(rings, base, top, wall, roof, style, seed) {
    rings.forEach((r, k) => {
      const ring = signedArea(r) > 0 === (k === 0) ? r : [...r].reverse()
      ring.forEach((p, i) => this.wall(p, ring[(i + 1) % ring.length], base, top, wall, style, seed, top))
    })
    this.cap(rings, top, 1, roof, 0, seed, top)
    if (base > 0) this.cap(rings, base, -1, wall, 0, seed, top)
  }
  // Surface of revolution from [y, radius, r, g, b] rows; a repeated y starts a new colour band.
  lathe(x, z, rows, sides = 32) {
    for (let i = 0; i + 1 < rows.length; i++) {
      const [y0, r0, ...rgb] = rows[i], [y1, r1] = rows[i + 1]
      if (y1 === y0) continue
      const slope = (r0 - r1) / (y1 - y0), l = Math.hypot(1, slope)
      const ring = [...Array(sides + 1).keys()].map((k) => {
        const c = Math.cos((k / sides) * 2 * Math.PI), s = Math.sin((k / sides) * 2 * Math.PI), n = [c / l, slope / l, s / l]
        return [this.vert(x + c * r0, y0, z + s * r0, n, rgb, 0), this.vert(x + c * r1, y1, z + s * r1, n, rgb, 0)]
      })
      for (let k = 0; k < sides; k++) {
        this.tri(ring[k][0], ring[k + 1][0], ring[k + 1][1])
        this.tri(ring[k][0], ring[k + 1][1], ring[k][1])
      }
    }
  }
}

function signedArea(r) {
  return r.reduce((s, [x, z], i) => s + x * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * z, 0) / 2
}

function addBuilding(mesh, b, far = false) {
  if (b.lathe) return mesh.lathe(b.x, b.z, b.lathe)
  for (let { base, top, rings } of b.solids) {
    // A tower on a podium must reach the ground itself: the podium may be in a tile that is not loaded.
    if (far && (base === 0 || (base > 5 && base < TALL))) base = BED_Y
    mesh.solid(rings, base, top, b.wall, b.roof, b.style, b.seed)
    if (!b.canopy) continue
    let last = null
    for (const [x, z] of rings[0]) { // posts, so station roofs and forecourts do not hover
      if (last && Math.hypot(x - last[0], z - last[1]) < 4) continue
      last = [x, z]
      const px = x + Math.sign(b.x - x) * 0.4, pz = z + Math.sign(b.z - z) * 0.4, r = 0.15
      mesh.solid([[[px - r, pz - r], [px + r, pz - r], [px + r, pz + r], [px - r, pz + r]]], 0, base, b.wall, b.roof, 0, b.seed)
    }
  }
}

// Reorder for the vertex cache, drop unused vertices, then meshopt-encode each stream.
function encodeMesh(mesh, withUv) {
  const idx = new Uint32Array(mesh.idx)
  const [remap, count] = MeshoptEncoder.reorderMesh(idx, true, true)
  const stream = (values, Type, width) => {
    const a = new Type(count * width)
    remap.forEach((to, from) => { if (to !== 0xffffffff) for (let k = 0; k < width; k++) a[to * width + k] = values[from * width + k] })
    return MeshoptEncoder.encodeVertexBuffer(new Uint8Array(a.buffer), count, width * Type.BYTES_PER_ELEMENT)
  }
  const small = count <= 65535 ? new Uint16Array(idx) : idx
  return {
    count, indices: idx.length, wide: small === idx,
    streams: {
      pos: stream(mesh.pos, Int16Array, 4), nrm: stream(mesh.nrm, Int8Array, 4), col: stream(mesh.col, Uint8Array, 4),
      ...(withUv && { uv: stream(mesh.uv, Uint16Array, 2) }),
      idx: MeshoptEncoder.encodeIndexBuffer(new Uint8Array(small.buffer), idx.length, small.BYTES_PER_ELEMENT),
    },
  }
}

function pack(file, ox, oz, meshes, lines = {}) {
  const chunks = [], header = { o: [ox, oz], meshes: {}, lines: {} }
  let at = 0
  const push = (bytes) => {
    const ref = [at, bytes.length], pad = (4 - (bytes.length % 4)) % 4
    chunks.push(bytes, new Uint8Array(pad))
    at += bytes.length + pad
    return ref
  }
  for (const [name, mesh] of Object.entries(meshes)) {
    if (!mesh.idx.length) continue
    const { streams, ...info } = encodeMesh(mesh, name === 'buildings')
    header.meshes[name] = { ...info, q: mesh.q, ...Object.fromEntries(Object.entries(streams).map(([k, v]) => [k, push(v)])) }
    triangles += info.indices / 3
  }
  for (const [name, polylines] of Object.entries(lines)) {
    if (!polylines.length) continue
    const xy = new Int16Array(polylines.flat().flatMap(([x, z]) => [Math.round((x - ox) / Q), Math.round((z - oz) / Q)]))
    header.lines[name] = { n: polylines.map((l) => l.length), xy: push(new Uint8Array(xy.buffer)) }
  }
  const json = new TextEncoder().encode(JSON.stringify(header))
  const start = (8 + json.length + 3) & ~3
  const raw = new Uint8Array(start + at)
  new DataView(raw.buffer).setUint32(0, MAGIC, true)
  new DataView(raw.buffer).setUint32(4, json.length, true)
  raw.set(json, 8)
  let o = start
  for (const c of chunks) { raw.set(c, o); o += c.length }
  const packed = deflateSync(raw, { level: 9 })
  writeFileSync(out + file, packed)
  hash.update(packed)
  return packed.length
}

await MeshoptEncoder.ready
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const hash = createHash('sha256')
let triangles = 0

const top = (b) => (b.lathe ? b.lathe.at(-1)[0] : Math.max(...b.solids.map((s) => s.top)))
const cells = new Map()
const cx = GRID_X0 + (GRID_N * TILE) / 2, cz = GRID_Z0 + (GRID_N * TILE) / 2
const skyline = new Mesh(cx, cz, 0.05)
let tall = 0, solids = 0
for (const b of buildings) {
  if (!b.lathe && !b.solids.length) continue
  solids += b.lathe ? 1 : b.solids.length
  const clamp = (v) => Math.min(GRID_N - 1, Math.max(0, Math.floor(v)))
  const key = `${clamp((b.x - GRID_X0) / TILE)}_${clamp((b.z - GRID_Z0) / TILE)}`
  if (!cells.has(key)) cells.set(key, [])
  cells.get(key).push(b)
  if (top(b) >= TALL) { addBuilding(skyline, b, true); tall++ }
}

const tiles = []
for (const { tx, tz, surface, shore, marks } of ground.tiles) {
  const ox = GRID_X0 + (tx + 0.5) * TILE, oz = GRID_Z0 + (tz + 0.5) * TILE
  const mesh = { buildings: new Mesh(ox, oz), ground: new Mesh(ox, oz), water: new Mesh(ox, oz), marks: new Mesh(ox, oz) }
  const here = cells.get(`${tx}_${tz}`) ?? []
  for (const b of here) if (top(b) < TALL) addBuilding(mesh.buildings, b)
  for (const [name, polys] of Object.entries(surface)) {
    for (const rings of polys) {
      if (WATER[name]) mesh.water.cap(rings, WATER_Y, 1, ...WATER[name])
      else mesh.ground.cap(rings, 0, 1, hex(GROUND[name][0]), GROUND[name][1])
    }
  }
  for (const line of shore) for (let i = 0; i + 1 < line.length; i++) mesh.ground.wall(line[i], line[i + 1], BED_Y, 0, ...QUAY)
  for (const [x0, z0, x1, z1, w] of marks) {
    const l = Math.hypot(x1 - x0, z1 - z0), nx = ((z1 - z0) / l) * (w / 2), nz = (-(x1 - x0) / l) * (w / 2)
    mesh.marks.cap([[[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]]], 0.02, 1, ...MARK)
  }
  const walls = here.flatMap((b) => b.solids.filter((s) => s.base < 2).flatMap((s) => s.rings.map((r) => [...r, r[0]])))
  const id = `t_${tx}_${tz}`
  const bytes = pack(`${id}.bin`, ox, oz, mesh, { walls, shore })
  tiles.push({ id, tx, tz, bytes, buildings: here.length })
}

const land = new Mesh(cx, cz, 0.5), water = new Mesh(cx, cz, 0.5)
for (const [name, drop] of [['around', 0], ['under', 2]])
  for (const [kind, polys] of Object.entries(ground.far[name]))
    for (const rings of polys) {
      if (WATER[kind]) water.cap(rings, WATER_Y - drop, 1, ...WATER[kind])
      else land.cap(rings, -drop, 1, hex(GROUND.land[0]), GROUND.land[1])
    }
const baseBytes = pack('base.bin', cx, cz, { buildings: skyline, ground: land, water })

const bytes = tiles.reduce((s, t) => s + t.bytes, baseBytes)
const manifest = {
  version: 1, rev: hash.digest('hex').slice(0, 10),
  origin: { lat: 6.927, lng: 79.845 }, tileSize: TILE, grid: { x0: GRID_X0, z0: GRID_Z0, n: GRID_N },
  spawn: ground.spawn, base: { file: 'base.bin', bytes: baseBytes, buildings: tall },
  stats: { merged: stats.merged, sources: stats.sources, heights: stats.heights, solids, triangles, bytes },
  tiles,
}
writeFileSync(`${out}manifest.json`, JSON.stringify(manifest))
const total = bytes + statSync(`${out}manifest.json`).size
const biggest = tiles.reduce((a, b) => (b.bytes > a.bytes ? b : a))
console.log(`tiles: ${stats.merged} merged buildings (${Object.entries(stats.sources).map(([k, v]) => `${k} ${v}`).join(', ')}), ` +
  `${tiles.length} tiles + base.bin (${tall} buildings of ${TALL} m or more), ${(triangles / 1e6).toFixed(2)} M triangles`)
console.log(`tiles: ${(total / 1e6).toFixed(2)} MB total, base ${(baseBytes / 1e3).toFixed(0)} kB, largest ${biggest.id} ${(biggest.bytes / 1e3).toFixed(0)} kB`)
