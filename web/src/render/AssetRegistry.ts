import { AnimationMixer, Box3, Group, Mesh, Quaternion, Vector3, type AnimationAction, type Object3D, type Scene } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { Override } from '../tiles/format'
import { MIRRORED } from '../world/water'

declare const __MODELS__: Record<string, string>
interface Landmark {
  file: string
  x: number
  z: number
  height: number
  seeds?: number[]
}
interface Manifest {
  landmarks: Record<string, Landmark>
  npcs: Record<string, string>
  vehicles: Record<string, string>
}

export class AssetRegistry {
  private readonly files = new Map<string, GLTF>()
  readonly loadedGlbs: string[] = []
  readonly replaced = new Set<string>()
  readonly overrides: Override[] = []

  async load(scene: Scene) {
    const base = new URL('assets/', document.baseURI)
    if (!Object.keys(__MODELS__).length) return
    const [manifest, { GLTFLoader }, { DRACOLoader, DRACO_GLTF_CONFIG }, { MeshoptDecoder }] = await Promise.all([
      fetch(new URL('manifest.json', base)).then((r) => r.json() as Promise<Manifest>),
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/loaders/DRACOLoader.js'),
      import('meshoptimizer/decoder'),
    ])
    const draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG).setWorkerLimit(2)
    const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder)
    const paths = {
      ...manifest.vehicles,
      ...manifest.npcs,
      ...Object.fromEntries(Object.entries(manifest.landmarks).map(([key, spec]) => [key, spec.file])),
    }
    await Promise.all(
      Object.entries(paths).map(async ([key, file]) => {
        const version = __MODELS__[file]
        if (!version) return
        try {
          const url = new URL(file, base)
          url.searchParams.set('v', version)
          const gltf = await loader.loadAsync(url.href)
          const bounds = new Box3().setFromObject(gltf.scene)
          if (bounds.isEmpty() || !Number.isFinite(bounds.max.y) || bounds.max.y <= bounds.min.y || bounds.max.z <= bounds.min.z) return
          this.files.set(key, gltf)
          const landmark = manifest.landmarks[key]
          if (landmark) {
            const { x, z, seeds, height } = landmark
            const object = this.instance(key, height, 'y')!
            object.position.set(x, 0, z)
            object.traverse((node) => node.layers.enable(MIRRORED))
            scene.add(object)
            this.replaced.add(key)
            if (seeds) this.overrides.push({ x, z, seeds })
          }
          this.loadedGlbs.push(file)
        } catch {
          this.files.delete(key)
          console.info('Using built-in model for', key)
        }
      }),
    )
    draco.dispose()
  }

  has(key: string) {
    return this.files.has(key)
  }
  instance(key: string, size: number, axis: 'y' | 'z') {
    const source = this.files.get(key)
    if (!source) return
    const object = clone(source.scene),
      pivot = new Group(),
      root = new Group()
    pivot.rotation.y = Math.PI // imported +Z faces local -Z
    pivot.add(object)
    const box = new Box3().setFromObject(pivot),
      span = box.getSize(new Vector3())[axis]
    if (!(span > 0)) throw new Error('Empty model axis')
    const center = box.getCenter(new Vector3()),
      scale = size / span
    pivot.scale.setScalar(scale)
    pivot.position.set(-center.x, -box.min.y, -center.z).multiplyScalar(scale)
    pivot.traverse((node) => {
      if (node instanceof Mesh) node.castShadow = node.receiveShadow = true
    })
    root.add(pivot)
    root.updateMatrixWorld(true)
    return root
  }

  human(key: string) {
    const root = this.instance(key, 1.76, 'y')
    if (!root) return
    const mixer = new AnimationMixer(root),
      clips = this.files.get(key)!.animations
    let playing: AnimationAction | undefined
    return {
      root,
      update(speed: number, dt: number) {
        const name = speed > 3 ? 'run' : speed > 0.1 ? 'walk' : 'idle'
        const clip = clips.find((c) => c.name.toLowerCase().includes(name)) ?? clips[0]
        if (!clip) return
        const action = mixer.clipAction(clip)
        if (playing !== action) {
          playing?.fadeOut(0.18)
          playing = action.reset().fadeIn(0.18).play()
        }
        mixer.update(dt)
      },
    }
  }
}

// Rotate in the chassis frame, preserving arbitrary bind orientations. For
// meshes exported at the car origin insert a pivot at the actual wheel centre.
export function wheelRig(root: Group) {
  const parts: Object3D[] = []
  root.traverse((node) => {
    if (!/(wheel|tyre|tire)/i.test(node.name) || /steering|spare|handle|^wheels$/i.test(node.name)) return
    for (let p = node.parent; p; p = p.parent) if (parts.includes(p)) return
    parts.push(node)
  })
  const wheels = parts.map((part) => {
    const bounds = new Box3().setFromObject(part)
    const pos = part.getWorldPosition(new Vector3())
    let hub = part
    if (part.type !== 'Bone' && !bounds.isEmpty() && part.type !== 'SkinnedMesh') {
      hub = new Group()
      bounds.getCenter(pos)
      hub.position.copy(pos)
      root.add(hub)
      hub.attach(part)
    }
    const frame = hub.parent!.getWorldQuaternion(new Quaternion()).invert()
    const right = new Vector3(1, 0, 0).applyQuaternion(frame),
      up = new Vector3(0, 1, 0).applyQuaternion(frame)
    const front = /front|[._-]f[lr]?($|[._-])/i.test(part.name) || pos.z < -0.1
    return { hub, front, right, up, bind: hub.quaternion.clone(), radius: bounds.getSize(new Vector3()).y / 2 || Math.max(0.16, pos.y) }
  })
  const turn = new Quaternion()
  return (travel: number, steer: number) => {
    for (const { hub, bind, front, right, up, radius } of wheels) {
      hub.quaternion
        .setFromAxisAngle(up, front ? -steer : 0)
        .multiply(turn.setFromAxisAngle(right, -travel / radius))
        .multiply(bind)
    }
  }
}
