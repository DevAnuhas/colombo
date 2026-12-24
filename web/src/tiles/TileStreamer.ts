import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector2, Vector3, type Material, type Scene, type WebGLRenderer } from 'three'
import { QUALITY } from '../quality'
import type { Collision } from '../ride/Collision'
import type { Fields } from '../world/surfaces'
import { MIRRORED } from '../world/water'
import type { DecodedMesh, DecodedTile, DecodeReply, DecodeRequest, Manifest, MeshKind, Override, TileRef } from './format'

const MAX_IN_FLIGHT = 6
const ATTACH_PER_FRAME = 2 // GPU uploads happen on attach, so spread them out
const RETRY_MS = 4000
const FIRST = 12 // tiles around the player that load before the backdrop does
const RELIEF_SLACK = 90 // metres past `relief` before close-up detail is dropped again

export interface Reach {
  /** Metres from the player to the nearest edge of a tile. */
  tiles: number
  /** A full radius is about three quarters of this; the rest is the LRU tail. */
  maxTiles: number
  /** Ledges, awnings, kerbs and railings are built inside this distance. */
  relief: number
}
/** The whole grid with all its detail, for a camera that jumps across town. */
export const EVERYTHING: Reach = { tiles: Infinity, maxTiles: Infinity, relief: Infinity }

export class TileStreamer {
  /** Insertion order is recency: the first entry is the least recently needed tile. */
  private readonly loaded = new Map<string, Group>()
  private readonly inFlight = new Set<string>()
  private readonly retryAt = new Map<string, number>()
  private readonly arrived: { id: string; tile: DecodedTile }[] = []
  private readonly worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
  /** Tiles whose close-up detail is asked for or attached. */
  private readonly relief = new Set<string>()
  private readonly carved: { id: string; mesh: DecodedMesh }[] = []
  private carving = 0
  private wanted = new Set<string>()
  /** What stays loaded wherever the player goes: the skyline, the coast and the city beyond the grid. */
  private readonly resident: { id: string; file: string }[]
  /** Water surfaces currently in the scene, for the mirror. */
  readonly water: Mesh[] = []

  constructor(
    private readonly scene: Scene,
    private readonly manifest: Manifest,
    private readonly materials: Record<MeshKind, Material>,
    private readonly collision: Collision,
    private readonly baseUrl: string,
    private readonly fields: Fields,
    private readonly renderer: WebGLRenderer,
    private readonly overrides: Override[] = [],
    private readonly reach: Reach = QUALITY,
  ) {
    this.worker.onmessage = ({ data }: MessageEvent<DecodeReply>) => {
      this.inFlight.delete(data.id)
      if ('tile' in data) return void this.arrived.push(data)
      if ('relief' in data) {
        this.carving--
        return void (data.relief && this.carved.push({ id: data.id, mesh: data.relief }))
      }
      console.error(`tile ${data.id} failed: ${data.error}`)
      this.retryAt.set(data.id, performance.now() + RETRY_MS)
    }
    this.resident = [manifest.base, ...manifest.ring].map(({ file }) => ({ id: file.replace('.bin', ''), file }))
  }

  get loadedCount() { return this.loaded.size - this.resident.filter(({ id }) => this.loaded.has(id)).length }
  get pendingCount() { return [...this.wanted, ...this.resident.map(({ id }) => id)].filter((id) => !this.loaded.has(id)).length }

  /** Nothing left to load, build or attach, close-up detail included. */
  get settled() { return !this.pendingCount && !this.carving && !this.carved.length }

  /** True once the ground and walls exist here and up to `around` metres away, so it is safe to drive. */
  covers(x: number, z: number, around = 0) { return this.manifest.tiles.every((tile) => this.loaded.has(tile.id) || this.distance(tile, x, z) > around) }

  update(x: number, z: number) {
    const near = this.manifest.tiles
      .map((tile) => ({ tile, distance: this.distance(tile, x, z) }))
      .filter((t) => t.distance < this.reach.tiles)
      .sort((a, b) => a.distance - b.distance)
    this.wanted = new Set(near.map((t) => t.tile.id))

    const carved = this.arrived.length ? undefined : this.carved.shift()
    if (carved && this.relief.has(carved.id)) {
      this.drop(carved.id, 'relief') // a tile left and re-entered quickly answers twice
      this.loaded.get(carved.id)!.add(this.meshOf(carved.id, 'relief', carved.mesh))
    }
    for (const { id, tile } of this.arrived.splice(0, ATTACH_PER_FRAME)) this.attach(id, tile)
    for (const { tile } of near.toReversed()) this.touch(tile.id)
    for (const { id, file } of [...near.slice(0, FIRST).map(asFile), ...this.resident, ...near.slice(FIRST).map(asFile)]) {
      if (this.inFlight.size >= MAX_IN_FLIGHT) break
      if (!this.loaded.has(id) && !this.arrived.some((a) => a.id === id)) this.request(id, file)
    }
    for (const { tile: { id }, distance } of near) {
      if (distance < this.reach.relief && this.loaded.has(id) && !this.relief.has(id)) {
        this.relief.add(id)
        this.carving++
        this.send({ id, relief: true })
      } else if (distance > this.reach.relief + RELIEF_SLACK && this.relief.delete(id)) this.drop(id, 'relief')
    }
    for (const id of this.loaded.keys()) {
      if (this.loaded.size <= this.reach.maxTiles + this.resident.length) break
      if (id.startsWith('t_') && !this.wanted.has(id)) this.evict(id)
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
    this.send({ id, overrides: this.overrides, url: new URL(`${file}?v=${this.manifest.rev}`, this.baseUrl).href })
  }

  private send(message: DecodeRequest) { this.worker.postMessage(message) }

  private touch(id: string) {
    const group = this.loaded.get(id)
    if (!group) return
    this.loaded.delete(id)
    this.loaded.set(id, group)
  }

  private attach(id: string, tile: DecodedTile) {
    const group = new Group()
    group.name = id
    group.position.set(tile.origin[0], 0, tile.origin[1])
    group.updateMatrixWorld()
    group.matrixAutoUpdate = false
    this.scene.add(group)
    this.loaded.set(id, group)
    for (const [kind, data] of Object.entries(tile.meshes) as [MeshKind, DecodedMesh][]) {
      const mesh = this.meshOf(id, kind, data)
      group.add(mesh)
      if (kind === 'water') this.water.push(mesh)
    }
    this.collision.add(id, tile.walls, tile.shore)
    const ref = this.manifest.tiles.find((t) => t.id === id)
    if (ref && tile.fields) {
      const { patch, x, y } = this.fields.write(ref.tx, ref.tz, tile.fields, tile.rise)
      this.renderer.copyTextureToTexture(patch, this.fields.texture, null, new Vector2(x, y))
      patch.dispose()
    }
  }

  private meshOf(id: string, kind: MeshKind, data: DecodedMesh) {
    const mesh = new Mesh(geometryOf(data), this.materials[kind]), origin = this.loaded.get(id)!.position
    mesh.name = `${id}:${kind}`
    mesh.scale.setScalar(data.scale)
    mesh.castShadow = kind === 'buildings' || kind === 'relief'
    mesh.receiveShadow = kind !== 'water'
    if (kind === 'buildings' && !id.startsWith('ring')) mesh.layers.enable(MIRRORED)
    mesh.updateMatrix()
    mesh.matrixWorld.makeTranslation(origin.x, 0, origin.z).multiply(mesh.matrix)
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false
    return mesh
  }

  /** Remove one kind of mesh from a tile, or all of them. */
  private drop(id: string, kind?: MeshKind) {
    const group = this.loaded.get(id)
    for (const mesh of [...(group?.children ?? [])] as Mesh[]) {
      if (kind && mesh.name !== `${id}:${kind}`) continue
      group!.remove(mesh)
      mesh.geometry.dispose()
      const i = this.water.indexOf(mesh)
      if (i >= 0) this.water.splice(i, 1)
    }
  }

  private evict(id: string) {
    this.drop(id)
    this.scene.remove(this.loaded.get(id)!)
    this.loaded.delete(id)
    this.relief.delete(id)
    this.send({ id, forget: true })
    this.collision.remove(id)
  }
}

const asFile = ({ tile: { id } }: { tile: TileRef }) => ({ id, file: `${id}.bin` })

function geometryOf(data: DecodedMesh) {
  const geometry = new BufferGeometry()
  const pos = new BufferAttribute(data.pos, 4)
  geometry.setAttribute('position', pos)
  geometry.setAttribute('tint', new BufferAttribute(data.col, 4, true))
  if (data.nrm && data.uv) {
    // three declares position and normal as vec3. Bind the same buffers again to read their fourth component.
    const nrm = new BufferAttribute(data.nrm, 4, true)
    geometry.setAttribute('normal', nrm)
    geometry.setAttribute('posTop', pos)
    geometry.setAttribute('nrmSeed', nrm)
    geometry.setAttribute('along', new BufferAttribute(data.uv, 4))
  }
  geometry.setIndex(new BufferAttribute(data.idx, 1))
  // The graphics card has its own copy after the first draw. Phones cannot spare the memory for a second one.
  for (const attribute of [...Object.values(geometry.attributes), geometry.index!] as BufferAttribute[]) attribute.onUpload(function (this: BufferAttribute) { this.array = this.array.slice(0, 0) })
  const [x, y, z, radius] = data.sphere
  geometry.boundingSphere = new Sphere(new Vector3(x, y, z), radius)
  return geometry
}
