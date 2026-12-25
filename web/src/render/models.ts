import {
  BufferAttribute, BufferGeometry, Matrix4, Mesh, Quaternion, Vector3,
  type InterleavedBufferAttribute, type MeshStandardMaterial, type Object3D,
} from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { handling, type Kind } from '../game/Handling'
import motionUrl from './motion.json?url'
import type { Motion } from './Skeleton'
import { looks, type Look } from './wardrobe'

declare const __MODELS__: Record<string, string>
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

/** One of the models that ship with the game, built by pipeline/models. */
export async function loadModel(file: string): Promise<GLTF> {
  const url = new URL(`assets/${file}`, document.baseURI)
  url.searchParams.set('v', __MODELS__[file] ?? '')
  try {
    return await loader.loadAsync(url.href)
  } catch (cause) {
    throw new Error(`${file} did not load.`, { cause })
  }
}

/** Compressed files store small integers; moving those would clip them. */
function floats(from: BufferAttribute | InterleavedBufferAttribute) {
  const out = new Float32Array(from.count * from.itemSize)
  for (let i = 0; i < from.count; i++) for (let k = 0; k < from.itemSize; k++) out[i * from.itemSize + k] = from.getComponent(i, k)
  return new BufferAttribute(out, from.itemSize)
}

function baked(mesh: Mesh) {
  const g = new BufferGeometry()
  for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) g.setAttribute(name, name === 'position' || name === 'normal' ? floats(attribute as BufferAttribute) : attribute)
  g.setIndex(mesh.geometry.index)
  return g.applyMatrix4(mesh.matrixWorld)
}

export type Part = 'body' | 'glass' | 'wheel' | 'steer' | 'far'
export interface VehicleModel {
  parts: Partial<Record<Part, BufferGeometry>> & Record<'body' | 'wheel' | 'far', BufferGeometry>
  skin: MeshStandardMaterial
  hubs: { at: Vector3; front: boolean }[]
  /** Wheel radius. */
  r: number
  /** The right headlamp, or the only one. */
  lamp: Vector3
  pivot: Vector3
  /** Of the steering, upwards. */
  axis: Vector3
  /** Where people sit, facing -z. three.js takes the dots out of names: `driver`, `passenger`, `passenger3`. */
  seats: Map<string, Matrix4>
}

async function vehicle(kind: Kind): Promise<VehicleModel> {
  const { scene } = await loadModel(`vehicles/${kind}.glb`)
  scene.updateMatrixWorld(true)
  const nodes: Object3D[] = [], parts: Partial<Record<Part, BufferGeometry>> = {}
  let skin: MeshStandardMaterial | undefined
  scene.traverse((node) => {
    nodes.push(node)
    if (!(node instanceof Mesh)) return
    parts[node.name as Part] = baked(node)
    skin ??= node.material as MeshStandardMaterial
  })
  const { body, wheel, far, steer } = parts, pivot = nodes.find((n) => n.name.startsWith('pivot'))
  if (!body || !wheel || !far || !skin) throw new Error(`vehicles/${kind}.glb is incomplete.`)
  const at = pivot?.position.clone() ?? new Vector3()
  steer?.translate(-at.x, -at.y, -at.z) // turns about its own origin
  wheel.computeBoundingBox()
  return {
    parts: { ...parts, body, wheel, far }, skin,
    hubs: nodes.filter((n) => n.name.startsWith('hub')).map((n) => ({ at: n.position, front: n.name.includes('front') })),
    r: wheel.boundingBox!.max.y,
    lamp: nodes.find((n) => n.name === 'lamp')!.position,
    pivot: at,
    axis: new Vector3(0, 1, 0).applyQuaternion(pivot?.quaternion ?? new Quaternion()),
    seats: new Map(nodes.filter((n) => n.name.startsWith('seat')).map((n) => [n.name.replace(/^seat\W?/, ''), n.matrixWorld])),
  }
}

/** Waits for all of them and says how far it is. */
function all<T>(jobs: Promise<T>[], step: (share: number) => void) {
  let done = 0
  return Promise.all(jobs.map(async (job) => {
    const result = await job
    step(++done / jobs.length)
    return result
  }))
}

export type Garage = Record<Kind, VehicleModel>
export async function loadGarage(step: (share: number) => void): Promise<Garage> {
  const kinds = Object.keys(handling) as Kind[]
  const models = await all(kinds.map(vehicle), step)
  return Object.fromEntries(kinds.map((kind, i) => [kind, models[i]])) as Garage
}

export interface Crowd {
  motion: Motion
  models: Record<Look, { near: BufferGeometry; far: BufferGeometry; skin: MeshStandardMaterial }>
}
export async function loadCrowd(step: (share: number) => void): Promise<Crowd> {
  const names = Object.keys(looks) as Look[]
  const [motion, people] = await Promise.all([
    fetch(motionUrl).then((response) => {
      if (!response.ok) throw new Error(`People did not load (${response.status}).`)
      return response.json() as Promise<Motion>
    }),
    all(names.map(async (look) => {
      const { scene } = await loadModel(`people/${look}.glb`)
      scene.updateMatrixWorld(true)
      const near = scene.getObjectByName('near') as Mesh | undefined, far = scene.getObjectByName('far') as Mesh | undefined
      if (!near || !far) throw new Error(`people/${look}.glb is incomplete.`)
      return { near: baked(near), far: baked(far), skin: near.material as MeshStandardMaterial }
    }), step),
  ])
  return { motion, models: Object.fromEntries(names.map((look, i) => [look, people[i]])) as Crowd['models'] }
}
