/** Shapes shared by the pipeline output, the decode worker and the streamer. */

export interface TileRef { id: string; tx: number; tz: number; bytes: number; buildings: number }

export interface Manifest {
  rev: string
  tileSize: number
  grid: { x0: number; z0: number; n: number }
  spawn: { x: number; z: number; heading: number }
  base: { file: string; bytes: number }
  tiles: TileRef[]
}

export type MeshKind = 'buildings' | 'ground' | 'water' | 'marks'

export interface DecodedMesh {
  scale: number
  pos: Int16Array<ArrayBuffer>
  nrm: Int8Array<ArrayBuffer>
  col: Uint8Array<ArrayBuffer>
  uv?: Uint16Array<ArrayBuffer>
  idx: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>
  /** Bounding sphere in quantised units: x, y, z, radius. */
  sphere: [number, number, number, number]
}

export interface DecodedTile {
  origin: [number, number]
  meshes: Partial<Record<MeshKind, DecodedMesh>>
  /** Collision segments in world metres: x0, z0, x1, z1 repeated. */
  walls: Float32Array<ArrayBuffer>
  shore: Float32Array<ArrayBuffer>
}

export interface DecodeRequest { id: string; url: string }
export type DecodeReply = { id: string; tile: DecodedTile } | { id: string; error: string }
