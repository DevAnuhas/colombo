/** Fetch and unpack tiles off the main thread, then build the city from footprints. See pipeline/08_tile.mjs for the layout. */
import { inflateSync } from 'fflate'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { relief, shell, type Solid } from '../kit/buildings'
import { decks, edges } from '../kit/edges'
import { bend, MeshBuilder, sphereOf } from '../kit/MeshBuilder'
import type { DecodedMesh, DecodedTile, DecodeReply, DecodeRequest, MeshKind, Override } from './format'

const MAGIC = 0x32544c43
const LINE_UNIT = 0.02
const SHORES = ['beach', 'quay', 'seawall', 'lake', 'parapet', 'guard'] // the bank below a deck is no obstacle

type Ref = [offset: number, length: number]
interface MeshHeader { count: number; indices: number; wide: boolean; q: number; pos: Ref; col: Ref; idx: Ref }
interface SolidsHeader { count: number; q: number; rings: Ref; sizes: Ref; xz: Ref; edges: Ref; tris: Ref; cap: Ref; y: Ref; look: Ref }
interface Header {
  o: [number, number]
  solids?: SolidsHeader
  meshes: Partial<Record<MeshKind | 'deck', MeshHeader>>
  lines: Partial<Record<string, { n: number[]; xy: Ref }>>
  fields?: Ref
  rise?: Ref
}
interface Parts { solids: Solid[]; lines: Partial<Record<string, Float64Array[]>>; rise?: Uint8Array<ArrayBuffer> }

/** Footprints of the loaded tiles, kept so close-up detail can be built when the player comes near. */
const parts = new Map<string, Parts>()

function decode(id: string, raw: Uint8Array, overrides: Override[]): DecodedTile {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  if (view.getUint32(0, true) !== MAGIC) throw new Error('not a Colombo tile')
  const jsonLength = view.getUint32(4, true)
  const header = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jsonLength))) as Header
  const start = (8 + jsonLength + 3) & ~3
  const at = ([o, n]: Ref) => raw.subarray(start + o, start + o + n)
  /** 16-bit values stored as a plane of low bytes and a plane of high bytes. */
  const wide = (ref: Ref) => {
    const bytes = at(ref), n = bytes.length / 2, out = new Int16Array(n)
    for (let i = 0; i < n; i++) out[i] = bytes[i] | (bytes[n + i] << 8)
    return out
  }
  const running = (values: Int16Array) => {
    for (let i = 2; i < values.length; i++) values[i] += values[i - 2]
    return values
  }

  const mesh = (m: MeshHeader): DecodedMesh => {
    const vertices = (ref: Ref, stride: number) => {
      const target = new Uint8Array(m.count * stride)
      MeshoptDecoder.decodeVertexBuffer(target, m.count, stride, at(ref))
      return target.buffer
    }
    const size = m.wide ? 4 : 2, index = new Uint8Array(m.indices * size)
    MeshoptDecoder.decodeIndexBuffer(index, m.indices, size, at(m.idx))
    const pos = new Int16Array(vertices(m.pos, 8))
    return {
      scale: m.q, pos, sphere: sphereOf(pos), col: new Uint8Array(vertices(m.col, 4)),
      idx: m.wide ? new Uint32Array(index.buffer) : new Uint16Array(index.buffer),
    }
  }

  const solids: Solid[] = []
  if (header.solids) {
    const h = header.solids, rings = at(h.rings), sizes = wide(h.sizes), xz = running(wide(h.xz)), edge = at(h.edges)
    const tris = wide(h.tris), cap = wide(h.cap), y = wide(h.y), look = at(h.look)
    let ring = 0, point = 0, triangle = 0
    for (let k = 0; k < h.count; k++) {
      const s: Solid = {
        rings: [], edges: [], cap: Uint16Array.from(cap.subarray(triangle, triangle + tris[k] * 3)),
        base: y[k * 2] * h.q, top: y[k * 2 + 1] * h.q,
        wall: [look[k * 9], look[k * 9 + 1], look[k * 9 + 2]], roof: [look[k * 9 + 3], look[k * 9 + 4], look[k * 9 + 5]],
        style: look[k * 9 + 6], seed: look[k * 9 + 7], roofKind: look[k * 9 + 8],
      }
      triangle += tris[k] * 3
      for (let r = 0; r < rings[k]; r++) {
        const n = sizes[ring++]
        s.rings.push(Float64Array.from(xz.subarray(point * 2, (point + n) * 2), (v) => v * h.q))
        s.edges.push(edge.slice(point, point + n))
        point += n
      }
      // Style 0 keeps the original footprint for physics but omits shell and relief.
      if (overrides.length && s.style) {
        const ring = s.rings[0]
        let x = 0, z = 0
        for (let j = 0; j < ring.length; j += 2) { x += ring[j]; z += ring[j + 1] }
        if (overrides.some(o => o.seeds.includes(s.seed) &&
          Math.hypot(x * 2 / ring.length + header.o[0] - o.x, z * 2 / ring.length + header.o[1] - o.z) < 135)) s.style = 0
      }
      solids.push(s)
    }
  }
  const lines: Parts['lines'] = {}
  for (const [name, line] of Object.entries(header.lines)) {
    const xy = running(wide(line!.xy))
    let from = 0
    lines[name] = line!.n.map((n) => Float64Array.from(xy.subarray(from * 2, (from += n) * 2), (v) => v * LINE_UNIT))
  }
  /** Bytes stored as differences along each row, one plane per channel. */
  const raster = (ref: Ref, channels: number) => {
    const packed = at(ref), size = packed.length / channels, n = Math.sqrt(size), out = new Uint8Array(packed.length)
    for (let k = 0; k < channels; k++) for (let i = 0, v = 0; i < size; i++) out[i * channels + k] = v = (i % n ? v : 0) + packed[k * size + i]
    return out
  }
  const fields = header.fields && raster(header.fields, 4), rise = header.rise && raster(header.rise, 1)
  const { deck, ...surfaces } = header.meshes, flat = Object.entries(surfaces).map(([k, m]) => [k, mesh(m)] as const)
  if (rise) for (const [kind, { pos, scale }] of flat) if (kind !== 'water') bend(pos, scale, rise)

  const close = id.startsWith('t_') // a tile to drive in, not backdrop
  if (close) parts.set(id, { solids, lines, rise: rise?.slice() }) // the original goes to the main thread

  const shells = new MeshBuilder(header.solids?.q ?? LINE_UNIT)
  decks(shells, lines, deck && mesh(deck))
  if (rise) shells.bend(rise)
  for (const s of solids) shell(shells, s)
  // Towers carry their own ledges and fins at any distance; there are fewer than a hundred of them.
  if (id === 'base') for (const s of solids) relief(shells, s)

  const [ox, oz] = header.o
  const walls: number[] = [], shore: number[] = []
  const segments = (out: number[], line: Float64Array, closed: boolean) => {
    for (let i = 0; i + (closed ? 0 : 3) < line.length; i += 2) {
      const j = (i + 2) % line.length
      out.push(line[i] + ox, line[i + 1] + oz, line[j] + ox, line[j + 1] + oz)
    }
  }
  if (close) for (const s of solids) if (s.base < 2) for (const r of s.rings) segments(walls, r, true)
  for (const name of SHORES) for (const line of lines[name] ?? []) segments(shore, line, false)

  return {
    origin: header.o,
    meshes: {
      ...Object.fromEntries(flat),
      ...(!shells.empty && { buildings: shells.finish() }),
    },
    walls: Float32Array.from(walls), shore: Float32Array.from(shore), fields, rise,
  }
}

function detail(id: string): DecodedMesh | null {
  const p = parts.get(id)
  if (!p) return null
  const m = new MeshBuilder(LINE_UNIT)
  edges(m, p.lines)
  if (p.rise) m.bend(p.rise)
  for (const s of p.solids) relief(m, s)
  return m.empty ? null : m.finish()
}

const buffersOf = (m: DecodedMesh) => [m.pos, m.col, m.idx, m.nrm, m.uv].flatMap((a) => (a ? [a.buffer] : []))
const reply = (message: DecodeReply, transfer: ArrayBuffer[] = []) => self.postMessage(message, { transfer })

self.onmessage = async ({ data }: MessageEvent<DecodeRequest>) => {
  const { id } = data
  try {
    if ('forget' in data) return void parts.delete(id)
    if ('relief' in data) {
      const mesh = detail(id)
      return reply({ id, relief: mesh }, mesh ? buffersOf(mesh) : [])
    }
    const response = await fetch(data.url)
    if (!response.ok) throw new Error(`${response.status} for ${data.url}`)
    const [packed] = await Promise.all([response.arrayBuffer(), MeshoptDecoder.ready])
    const tile = decode(id, inflateSync(new Uint8Array(packed)), data.overrides ?? [])
    reply({ id, tile }, [...Object.values(tile.meshes).flatMap(buffersOf), tile.walls.buffer, tile.shore.buffer, ...[tile.fields, tile.rise].flatMap((a) => (a ? [a.buffer] : []))])
  } catch (error) {
    reply({ id, error: String(error) })
  }
}
