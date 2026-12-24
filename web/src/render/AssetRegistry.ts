import { Box3, Group, Mesh, Vector3, type Object3D, type Scene } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'meshoptimizer/decoder'
import { MIRRORED } from '../world/water'

declare const __MODELS__: Record<string, string>
interface Landmark {
  file: string
  x: number
  z: number
  height: number
}

/** Landmarks somebody dropped into public/assets/landmarks, which stand in for the ones built in code. */
export class AssetRegistry {
  readonly loadedGlbs: string[] = []
  readonly replaced = new Set<string>()

  async load(scene: Scene) {
    if (!Object.keys(__MODELS__).some((file) => file.startsWith('landmarks/'))) return
    const base = new URL('assets/', document.baseURI)
    const [manifest, { DRACOLoader, DRACO_GLTF_CONFIG }] = await Promise.all([
      fetch(new URL('manifest.json', base)).then((r) => r.json() as Promise<{ landmarks: Record<string, Landmark> }>),
      import('three/addons/loaders/DRACOLoader.js'),
    ])
    const draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG).setWorkerLimit(2)
    const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder)
    await Promise.all(
      Object.entries(manifest.landmarks).map(async ([key, { file, x, z, height }]) => {
        const version = __MODELS__[file]
        if (!version) return
        try {
          const url = new URL(file, base)
          url.searchParams.set('v', version)
          const object = fitted((await loader.loadAsync(url.href)).scene, height)
          object.position.set(x, 0, z)
          object.traverse((node) => node.layers.enable(MIRRORED))
          scene.add(object)
          this.replaced.add(key)
          this.loadedGlbs.push(file)
        } catch {
          console.info('Using built-in model for', key)
        }
      }),
    )
    draco.dispose()
  }
}

/** Centred on its base, on the ground and `height` metres tall. */
function fitted(object: Object3D, height: number) {
  const pivot = new Group(),
    root = new Group()
  pivot.rotation.y = Math.PI // imported +Z faces local -Z
  pivot.add(object)
  const box = new Box3().setFromObject(pivot),
    size = box.getSize(new Vector3())
  if (!(size.y > 0 && size.z > 0 && Number.isFinite(size.y))) throw new Error('Empty model')
  const scale = height / size.y,
    center = box.getCenter(new Vector3())
  pivot.scale.setScalar(scale)
  pivot.position.set(-center.x, -box.min.y, -center.z).multiplyScalar(scale)
  pivot.traverse((node) => {
    if (node instanceof Mesh) node.castShadow = node.receiveShadow = true
  })
  root.add(pivot)
  root.updateMatrixWorld(true)
  return root
}
