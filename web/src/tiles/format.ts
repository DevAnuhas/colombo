/** Shapes shared by the pipeline output, the decode worker and the streamer. */

export interface TileRef { id: string; tx: number; tz: number; bytes: number }

/** A building modelled in code. Its footprints by part, a part that the map cuts up as several pieces, each with the height it starts at. */
export interface Hero { at: [x: number, z: number]; parts: Record<string, { base: number; ring: [x: number, z: number][] }[]> }

export interface Manifest {
  rev: string
  tileSize: number
  /** Distance-field samples along one side of a tile. */
  samples: number
  grid: { x0: number; z0: number; n: number }
  spawn: { x: number; z: number; heading: number }
  heroes: Record<string, Hero>
  base: { file: string; bytes: number }
  scene: { file: string; bytes: number }
  /** The coarse city beyond the grid, always resident. */
  ring: { file: string; bytes: number }[]
  tiles: TileRef[]
}

/** `buildings` is the silhouette; `relief` is street-level detail, built only for tiles close to the player. */
export type MeshKind = 'buildings' | 'relief' | 'ground' | 'water' | 'marks'

export interface DecodedMesh {
  scale: number
  /** x, y, z and the building top. */
  pos: Int16Array<ArrayBuffer>
  /** Normal and building seed. Flat ground has none. */
  nrm?: Int8Array<ArrayBuffer>
  /** Paint and surface class. */
  col: Uint8Array<ArrayBuffer>
  /** Metres along and up (or wall length) in 2 cm units, then two free channels. Kit meshes only. */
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
  /** Interleaved distance fields, `samples` squared times four. */
  fields?: Uint8Array<ArrayBuffer>
  /** How far bridge decks lift the ground, in steps of 5 mm on the same samples. Only where there is a bridge. */
  rise?: Uint8Array<ArrayBuffer>
}

export type DecodeRequest = { id: string; url: string } | { id: string; relief: true } | { id: string; forget: true }
export type DecodeReply = { id: string; tile: DecodedTile } | { id: string; relief: DecodedMesh | null } | { id: string; error: string }
