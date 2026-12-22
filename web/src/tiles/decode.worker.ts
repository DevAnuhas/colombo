/** Fetch, inflate and meshopt-decode tiles off the main thread. See pipeline/08_tile.mjs for the layout. */
import { inflateSync } from 'fflate'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import type { DecodedMesh, DecodedTile, DecodeReply, DecodeRequest, MeshKind } from './format'

const MAGIC = 0x31544c43
const LINE_UNIT = 0.02

type Ref = [offset: number, length: number]
interface MeshHeader { count: number; indices: number; wide: boolean; q: number; pos: Ref; nrm: Ref; col: Ref; uv?: Ref; idx: Ref }
interface Header {
  o: [number, number]
  meshes: Partial<Record<MeshKind, MeshHeader>>
  lines: Partial<Record<'walls' | 'shore', { n: number[]; xy: Ref }>>
}

function decode(raw: Uint8Array): DecodedTile {
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  if (view.getUint32(0, true) !== MAGIC) throw new Error('not a Colombo tile')
  const jsonLength = view.getUint32(4, true)
  const header = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + jsonLength))) as Header
  const start = (8 + jsonLength + 3) & ~3
  const at = ([o, n]: Ref) => raw.subarray(start + o, start + o + n)

  const vertices = (ref: Ref, count: number, stride: number) => {
    const target = new Uint8Array(count * stride)
    MeshoptDecoder.decodeVertexBuffer(target, count, stride, at(ref))
    return target.buffer
  }
  const mesh = (m: MeshHeader): DecodedMesh => {
    const size = m.wide ? 4 : 2
    const index = new Uint8Array(m.indices * size)
    MeshoptDecoder.decodeIndexBuffer(index, m.indices, size, at(m.idx))
    const pos = new Int16Array(vertices(m.pos, m.count, 8))
    return {
      scale: m.q, pos, sphere: sphereOf(pos),
      nrm: new Int8Array(vertices(m.nrm, m.count, 4)),
      col: new Uint8Array(vertices(m.col, m.count, 4)),
      ...(m.uv && { uv: new Uint16Array(vertices(m.uv, m.count, 4)) }),
      idx: m.wide ? new Uint32Array(index.buffer) : new Uint16Array(index.buffer),
    }
  }
  const segments = (line?: { n: number[]; xy: Ref }) => {
    if (!line) return new Float32Array(0)
    const xy = new Int16Array(at(line.xy).slice().buffer)
    const out = new Float32Array((xy.length / 2 - line.n.length) * 4)
    let from = 0, w = 0
    for (const n of line.n) {
      for (let i = from; i < from + n - 1; i++)
        for (const k of [0, 1, 2, 3]) out[w++] = xy[i * 2 + k] * LINE_UNIT + header.o[k % 2]
      from += n
    }
    return out
  }
  return {
    origin: header.o,
    meshes: Object.fromEntries(Object.entries(header.meshes).map(([k, m]) => [k, mesh(m)])),
    walls: segments(header.lines.walls), shore: segments(header.lines.shore),
  }
}

function sphereOf(pos: Int16Array): [number, number, number, number] {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pos.length; i += 4)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], pos[i + k])
      hi[k] = Math.max(hi[k], pos[i + k])
    }
  const half = lo.map((v, k) => (hi[k] - v) / 2)
  return [lo[0] + half[0], lo[1] + half[1], lo[2] + half[2], Math.hypot(...half)]
}

self.onmessage = async ({ data: { id, url } }: MessageEvent<DecodeRequest>) => {
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`${response.status} for ${url}`)
    const [packed] = await Promise.all([response.arrayBuffer(), MeshoptDecoder.ready])
    const tile = decode(inflateSync(new Uint8Array(packed)))
    const buffers = Object.values(tile.meshes).flatMap((m) => [m.pos, m.nrm, m.col, m.idx, ...(m.uv ? [m.uv] : [])])
    self.postMessage({ id, tile } satisfies DecodeReply, {
      transfer: [...buffers, tile.walls, tile.shore].map((a) => a.buffer),
    })
  } catch (error) {
    self.postMessage({ id, error: String(error) } satisfies DecodeReply)
  }
}
