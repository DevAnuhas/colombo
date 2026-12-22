import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3, type Material, type Scene } from 'three'
import type { Collision } from '../ride/Collision'
import type { DecodedMesh, DecodedTile, DecodeReply, Manifest, MeshKind, TileRef } from './format'

const LOAD_RADIUS = 900 // metres from the player to the nearest edge of a tile
const MAX_TILES = 80 // a full radius is about 60 tiles; the rest is the LRU tail
const MAX_IN_FLIGHT = 6
const ATTACH_PER_FRAME = 2 // GPU uploads happen on attach, so spread them out
const RETRY_MS = 4000

export class TileStreamer {
  /** Insertion order is recency: the first entry is the least recently needed tile. */
  private readonly loaded = new Map<string, Group>()
  private readonly inFlight = new Set<string>()
  private readonly retryAt = new Map<string, number>()
  private readonly arrived: { id: string; tile: DecodedTile }[] = []
  private readonly worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
  private wanted = new Set<string>()

  constructor(
    private readonly scene: Scene,
    private readonly manifest: Manifest,
    private readonly materials: Record<MeshKind, Material>,
    private readonly collision: Collision,
    private readonly baseUrl: string,
  ) {
    this.worker.onmessage = ({ data }: MessageEvent<DecodeReply>) => {
      this.inFlight.delete(data.id)
      if ('tile' in data) return void this.arrived.push(data)
      console.error(`tile ${data.id} failed: ${data.error}`)
      this.retryAt.set(data.id, performance.now() + RETRY_MS)
    }
    this.request('base', manifest.base.file)
  }

  get loadedCount() { return this.loaded.size - (this.loaded.has('base') ? 1 : 0) }
  get pendingCount() { return [...this.wanted].filter((id) => !this.loaded.has(id)).length }

  /** True once the ground and walls under this point exist, so it is safe to drive there. */
  covers(x: number, z: number) {
    const { x0, z0 } = this.manifest.grid, size = this.manifest.tileSize
    return this.loaded.has(`t_${Math.floor((x - x0) / size)}_${Math.floor((z - z0) / size)}`)
  }

  update(x: number, z: number) {
    const near = this.manifest.tiles
      .map((tile) => ({ tile, distance: this.distance(tile, x, z) }))
      .filter((t) => t.distance < LOAD_RADIUS)
      .sort((a, b) => a.distance - b.distance)
    this.wanted = new Set(near.map((t) => t.tile.id))

    for (const { id, tile } of this.arrived.splice(0, ATTACH_PER_FRAME)) this.attach(id, tile)
    for (const { tile } of near.toReversed()) this.touch(tile.id)
    for (const { tile } of near) {
      if (this.inFlight.size >= MAX_IN_FLIGHT) break
      if (!this.loaded.has(tile.id) && !this.arrived.some((a) => a.id === tile.id)) this.request(tile.id, `${tile.id}.bin`)
    }
    for (const id of this.loaded.keys()) {
      if (this.loaded.size <= MAX_TILES + 1) break
      if (id !== 'base' && !this.wanted.has(id)) this.evict(id)
    }
  }

  private distance({ tx, tz }: TileRef, x: number, z: number) {
    const { x0, z0 } = this.manifest.grid, half = this.manifest.tileSize / 2
    const dx = Math.abs(x - (x0 + (tx + 0.5) * 2 * half)) - half
    const dz = Math.abs(z - (z0 + (tz + 0.5) * 2 * half)) - half
    return Math.hypot(Math.max(dx, 0), Math.max(dz, 0))
  }

  private request(id: string, file: string) {
    if (this.inFlight.has(id) || performance.now() < (this.retryAt.get(id) ?? 0)) return
    this.inFlight.add(id)
    this.worker.postMessage({ id, url: new URL(`${file}?v=${this.manifest.rev}`, this.baseUrl).href })
  }

  private touch(id: string) {
    const group = this.loaded.get(id)
    if (!group) return
    this.loaded.delete(id)
    this.loaded.set(id, group)
  }

  private attach(id: string, tile: DecodedTile) {
    const group = new Group()
    group.name = id
    for (const [kind, data] of Object.entries(tile.meshes) as [MeshKind, DecodedMesh][]) {
      const mesh = new Mesh(geometryOf(data), this.materials[kind])
      mesh.name = `${id}:${kind}`
      mesh.position.set(tile.origin[0], 0, tile.origin[1])
      mesh.scale.setScalar(data.scale)
      mesh.castShadow = kind === 'buildings'
      mesh.receiveShadow = kind === 'buildings' || kind === 'ground' || kind === 'marks'
      group.add(mesh)
    }
    group.updateMatrixWorld(true)
    group.traverse((o) => { o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false })
    this.scene.add(group)
    this.loaded.set(id, group)
    this.collision.add(id, tile.walls, tile.shore)
  }

  private evict(id: string) {
    const group = this.loaded.get(id)!
    this.scene.remove(group)
    for (const mesh of group.children as Mesh[]) mesh.geometry.dispose()
    this.loaded.delete(id)
    this.collision.remove(id)
  }
}

function geometryOf(data: DecodedMesh) {
  const geometry = new BufferGeometry()
  const pos = new BufferAttribute(data.pos, 4), nrm = new BufferAttribute(data.nrm, 4, true)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('normal', nrm)
  // three declares position and normal as vec3. Bind the same buffers again to read their fourth component.
  geometry.setAttribute('posTop', pos)
  geometry.setAttribute('nrmSeed', nrm)
  geometry.setAttribute('tint', new BufferAttribute(data.col, 4, true))
  if (data.uv) geometry.setAttribute('along', new BufferAttribute(data.uv, 2))
  geometry.setIndex(new BufferAttribute(data.idx, 1))
  const [x, y, z, radius] = data.sphere
  geometry.boundingSphere = new Sphere(new Vector3(x, y, z), radius)
  return geometry
}
