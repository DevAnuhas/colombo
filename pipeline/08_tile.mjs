// Pack footprints and surfaces into tiles: earcut -> quantise -> meshopt -> deflate.
//
// File layout (after inflating): u32 magic, u32 header length, JSON header, padding to 4, payload.
// Every [offset, length] in the header points into the payload.
//   solids   buildings as footprints; the app's decode worker extrudes them and adds the relief:
//              rings u8/solid, sizes u16/ring, xz i16 x2/point (delta), edges u8/point, tris u16/solid,
//              cap u16 x3/triangle, y i16 x2/solid (base, top), look u8 x9/solid (wall rgb, roof rgb, style, seed, roof kind)
//   meshes   ground, water and lane paint: pos i16 x4 (w unused), col u8 x4 (a = ground class), idx; all of it faces up
//   lines    i16 x2 (delta): kerb, rails and one list per kind of shoreline; `n` holds the points per line
//   fields   u8 x4 per sample, as horizontal deltas in separate planes: see 05_roads_water.py
//   rise     u8 per sample, likewise: how far bridge decks lift the ground, in tiles that have one. Everything else is
//            stored as if flat and bent by the app. The `deck` mesh is the underside of those decks, for the same worker
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import earcut from 'earcut'
import { deflateSync } from 'fflate'
import { MeshoptEncoder } from 'meshoptimizer/encoder'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = `${root}web/public/tiles/`
const read = (name) => JSON.parse(readFileSync(`${root}data/work/${name}.json`))
const { buildings, heroes, ...stats } = read('buildings')
const ground = read('ground')
const outskirts = read('outskirts')
const fields = readFileSync(`${root}data/work/fields.bin`), rise = readFileSync(`${root}data/work/rise.bin`)

const TILE = 250, GRID_X0 = -780, GRID_Z0 = -1665, GRID_N = 12
const MAGIC = 0x32544c43 // "CLT2"
const Q = 0.02 // 2 cm steps, +-655 m reach
const WATER_Y = -1, BED_Y = -2.5, KERB = 0.12, SOFFIT_Y = -0.55
// Tall buildings are drawn from base.bin only, so the skyline survives when its tiles are not loaded.
const TALL = 45

// Alpha is the ground class; keep in sync with web/src/world/surfaces.ts.
const GROUND = { road: 10, rail: 11, path: 12, sidewalk: 13, sand: 14, grass: 15, land: 16 }
const LOW = new Set(['road', 'rail'])
const WATER = { sea: 0, lake: 1 }
const MARK = 20

class Mesh {
  constructor(ox, oz, q = Q) {
    Object.assign(this, { ox, oz, q, pos: [], col: [], idx: [], known: new Map() })
  }
  // Flat polygon with holes at height y, facing up.
  cap(rings, y, kind) {
    const { flat, triangles } = triangulate(rings)
    const at = []
    for (let i = 0; i < flat.length; i += 2) {
      const p = [flat[i] - this.ox, y, flat[i + 1] - this.oz].map((v) => Math.round(v / this.q))
      if (p.some((v) => Math.abs(v) > 32767)) throw new Error(`vertex out of quantisation range at ${flat[i]},${flat[i + 1]}`)
      const key = `${p},${kind}`
      if (!this.known.has(key)) {
        this.known.set(key, this.pos.length / 4)
        this.pos.push(...p, 0)
        this.col.push(255, 255, 255, kind)
      }
      at.push(this.known.get(key))
    }
    for (const t of triangles) this.idx.push(at[t])
  }
}

/** Earcut with every triangle wound to face up in (x east, y up, z south). */
function triangulate(rings) {
  const flat = [], holes = []
  for (const r of rings) {
    if (flat.length) holes.push(flat.length / 2)
    for (const [x, z] of r) flat.push(x, z)
  }
  const t = earcut(flat, holes)
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i] * 2, t[i + 1] * 2, t[i + 2] * 2]
    if ((flat[b] - flat[a]) * (flat[c + 1] - flat[a + 1]) - (flat[b + 1] - flat[a + 1]) * (flat[c] - flat[a]) > 0) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]]
  }
  return { flat, triangles: t }
}

// Reorder for the vertex cache, drop unused vertices, then meshopt-encode each stream.
function encodeMesh(mesh) {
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
      pos: stream(mesh.pos, Int16Array, 4), col: stream(mesh.col, Uint8Array, 4),
      idx: MeshoptEncoder.encodeIndexBuffer(new Uint8Array(small.buffer), idx.length, small.BYTES_PER_ELEMENT),
    },
  }
}

// Low bytes first, then high bytes: small values leave a run of zeros for deflate.
function planes(values) {
  const a = new Uint8Array(values.length * 2)
  values.forEach((v, i) => { a[i] = v & 255; a[values.length + i] = (v >> 8) & 255 })
  return a
}
const delta = (values, stride) => values.map((v, i) => (i < stride ? v : v - values[i - stride]))

function encodeSolids(list, ox, oz, q) {
  const rings = [], sizes = [], xz = [], edges = [], tris = [], cap = [], y = [], look = []
  for (const { b, s } of list) {
    rings.push(s.rings.length)
    s.rings.forEach((r, k) => {
      sizes.push(r.length)
      for (const [x, z] of r) xz.push(Math.round((x - ox) / q), Math.round((z - oz) / q))
      edges.push(...s.edges[k])
    })
    const { triangles } = triangulate(s.rings)
    tris.push(triangles.length / 3)
    cap.push(...triangles)
    y.push(Math.round(s.base / q), Math.round(s.top / q))
    look.push(...b.wall, ...b.roof, b.style, Math.min(b.seed, 255), s.roof_kind)
    triangleCount += triangles.length / 3
  }
  if (xz.some((v) => Math.abs(v) > 32767)) throw new Error('footprint out of quantisation range')
  return { count: list.length, q, streams: {
    rings: Uint8Array.from(rings), sizes: planes(sizes), xz: planes(delta(xz, 2)), edges: Uint8Array.from(edges),
    tris: planes(tris), cap: planes(cap), y: planes(y), look: Uint8Array.from(look),
  } }
}

function encodeFields(index) {
  const n = ground.samples, size = n * n, at = index * size * 4
  const a = new Uint8Array(size * 4)
  for (let k = 0; k < 4; k++)
    for (let i = 0; i < size; i++) a[k * size + i] = fields[at + i * 4 + k] - (i % n ? fields[at + (i - 1) * 4 + k] : 0)
  return a
}

/** Bridge heights of one tile, or nothing where it is flat. */
function encodeRise(index) {
  const n = ground.samples, plane = rise.subarray(index * n * n, (index + 1) * n * n)
  return plane.some((v) => v) ? Uint8Array.from(plane, (v, i) => v - (i % n ? plane[i - 1] : 0)) : undefined
}

function pack(file, ox, oz, { solids, meshes, lines = {}, field }) {
  const chunks = [], header = { o: [ox, oz], meshes: {}, lines: {} }
  let at = 0
  const push = (bytes) => {
    const ref = [at, bytes.length], pad = (4 - (bytes.length % 4)) % 4
    chunks.push(bytes, new Uint8Array(pad))
    at += bytes.length + pad
    return ref
  }
  const refs = (streams) => Object.fromEntries(Object.entries(streams).map(([k, v]) => [k, push(v)]))
  if (solids.list.length) {
    const { streams, ...info } = encodeSolids(solids.list, ox, oz, solids.q)
    header.solids = { ...info, ...refs(streams) }
  }
  for (const [name, mesh] of Object.entries(meshes)) {
    if (!mesh.idx.length) continue
    const { streams, ...info } = encodeMesh(mesh)
    header.meshes[name] = { ...info, q: mesh.q, ...refs(streams) }
    triangleCount += info.indices / 3
  }
  for (const [name, polylines] of Object.entries(lines)) {
    if (!polylines.length) continue
    const xy = polylines.flat().flatMap(([x, z]) => [Math.round((x - ox) / Q), Math.round((z - oz) / Q)])
    header.lines[name] = { n: polylines.map((l) => l.length), xy: push(planes(delta(xy, 2))) }
  }
  if (field !== undefined) {
    header.fields = push(encodeFields(field))
    const bridges = encodeRise(field)
    if (bridges) header.rise = push(bridges)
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
let triangleCount = 0

const cells = new Map()
const cx = GRID_X0 + (GRID_N * TILE) / 2, cz = GRID_Z0 + (GRID_N * TILE) / 2
const skyline = []
let tall = 0, solidCount = 0
for (const b of buildings) {
  if (!b.solids.length) continue
  solidCount += b.solids.length
  const clamp = (v) => Math.min(GRID_N - 1, Math.max(0, Math.floor(v)))
  const key = `${clamp((b.x - GRID_X0) / TILE)}_${clamp((b.z - GRID_Z0) / TILE)}`
  if (!cells.has(key)) cells.set(key, [])
  const far = b.style > 0 && Math.max(...b.solids.map((s) => s.top)) >= TALL
  tall += far
  for (const s of b.solids) {
    // A tall building is drawn from base.bin and only collides here, hence style 0. A tower on a podium
    // must reach the ground itself: the podium may be in a tile that is not loaded.
    cells.get(key).push({ b: far ? { ...b, style: 0 } : b, s })
    if (far) skyline.push({ b, s: s.base === 0 || (s.base > 5 && s.base < TALL) ? { ...s, base: BED_Y } : s })
  }
}

const tiles = []
ground.tiles.forEach(({ tx, tz, surface, deck, shore, kerb, rails, marks }, index) => {
  const ox = GRID_X0 + (tx + 0.5) * TILE, oz = GRID_Z0 + (tz + 0.5) * TILE
  const meshes = { ground: new Mesh(ox, oz), water: new Mesh(ox, oz), marks: new Mesh(ox, oz), deck: new Mesh(ox, oz) }
  for (const [name, polys] of Object.entries(surface))
    for (const rings of polys) {
      if (name in WATER) meshes.water.cap(rings, WATER_Y, WATER[name])
      else meshes.ground.cap(rings, LOW.has(name) ? 0 : KERB, GROUND[name])
    }
  for (const rings of deck) meshes.deck.cap(rings, SOFFIT_Y, 0)
  for (const [x0, z0, x1, z1, w, y] of marks) {
    const l = Math.hypot(x1 - x0, z1 - z0), nx = ((z1 - z0) / l) * (w / 2), nz = (-(x1 - x0) / l) * (w / 2)
    meshes.marks.cap([[[x0 + nx, z0 + nz], [x1 + nx, z1 + nz], [x1 - nx, z1 - nz], [x0 - nx, z0 - nz]]], y, MARK)
  }
  const list = cells.get(`${tx}_${tz}`) ?? []
  const id = `t_${tx}_${tz}`
  const bytes = pack(`${id}.bin`, ox, oz, { solids: { list, q: Q }, meshes, lines: { kerb, rails, ...shore }, field: index })
  tiles.push({ id, tx, tz, bytes })
})

const land = new Mesh(cx, cz, 0.5), water = new Mesh(cx, cz, 0.5)
for (const [surface, drop] of [[outskirts.far, 0], [ground.under, 2]])
  for (const [kind, polys] of Object.entries(surface))
    for (const rings of polys) {
      if (kind in WATER) water.cap(rings, WATER_Y - drop, WATER[kind])
      else land.cap(rings, -drop, GROUND.land)
    }
const baseBytes = pack('base.bin', cx, cz, { solids: { list: skyline, q: 0.05 }, meshes: { ground: land, water } })

// The city beyond the grid: always resident, in chunks so what is behind the camera can be skipped.
const flat = (list) => list.flatMap((b) => b.solids.map((s) => ({ b, s })))
const ring = outskirts.chunks.map(({ x, z, surface, buildings }, i) => {
  const mesh = new Mesh(x, z, 0.05)
  for (const [name, polys] of Object.entries(surface)) for (const rings of polys) mesh.cap(rings, 0, GROUND[name])
  return { file: `ring_${i}.bin`, bytes: pack(`ring_${i}.bin`, x, z, { solids: { list: flat(buildings), q: 0.05 }, meshes: { ground: mesh } }) }
})
ring.push({ file: 'ring_far.bin', bytes: pack('ring_far.bin', cx, cz, { solids: { list: flat(outskirts.towers), q: 0.25 }, meshes: {} }) })
const ringBytes = ring.reduce((s, r) => s + r.bytes, 0)

const scene = deflateSync(readFileSync(`${root}data/work/scene.json`), { level: 9 })
writeFileSync(`${out}scene.bin`, scene)
hash.update(scene)

const bytes = tiles.reduce((s, t) => s + t.bytes, baseBytes + ringBytes + scene.length)
const manifest = {
  version: 2, rev: hash.digest('hex').slice(0, 10),
  origin: { lat: 6.927, lng: 79.845 }, tileSize: TILE, samples: ground.samples, grid: { x0: GRID_X0, z0: GRID_Z0, n: GRID_N },
  spawn: ground.spawn, heroes, base: { file: 'base.bin', bytes: baseBytes, buildings: tall }, scene: { file: 'scene.bin', bytes: scene.length }, ring,
  stats: { merged: stats.merged, sources: stats.sources, heights: stats.heights, solids: solidCount, bytes },
  tiles,
}
writeFileSync(`${out}manifest.json`, JSON.stringify(manifest))
const total = bytes + statSync(`${out}manifest.json`).size
const biggest = tiles.reduce((a, b) => (b.bytes > a.bytes ? b : a))
console.log(`tiles: ${stats.merged} merged buildings (${Object.entries(stats.sources).map(([k, v]) => `${k} ${v}`).join(', ')}), ` +
  `${tiles.length} tiles + base.bin (${tall} buildings of ${TALL} m or more), ${(triangleCount / 1e3).toFixed(0)} k packed triangles`)
console.log(`tiles: ${(total / 1e6).toFixed(2)} MB total, base ${(baseBytes / 1e3).toFixed(0)} kB, outskirts ${(ringBytes / 1e3).toFixed(0)} kB, scene ${(scene.length / 1e3).toFixed(0)} kB, ` +
  `largest ${biggest.id} ${(biggest.bytes / 1e3).toFixed(0)} kB`)
