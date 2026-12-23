/** Thousands of identical objects: per-instance culling and level of detail, drawn with one InstancedMesh per level. */
import { Color, Frustum, InstancedMesh, Matrix4, Sphere, Vector3, type BufferGeometry, type Material, type PerspectiveCamera, type Scene } from 'three'
import { MIRRORED } from './water'

export interface Level {
  geometry: BufferGeometry
  material: Material
  /** Replacement for the shadow pass, for swaying or cut-out materials. */
  depth?: Material
  /** Farthest distance in metres at which this level is used. */
  until: number
  shadow?: boolean
  mirrored?: boolean
}

const SHADOW_KEEP = 70 // objects this close are drawn even outside the view, for the shadows they throw into it
const sphere = new Sphere(), frustum = new Frustum(), view = new Matrix4(), forward = new Vector3()

export class Scatter {
  private readonly meshes: InstancedMesh[]
  private readonly used: number[]
  private readonly eye = new Vector3(Infinity, 0, 0)
  private readonly look = new Vector3()

  /** `radius` and `lift` describe the bounding sphere of one unscaled object. */
  constructor(scene: Scene, private readonly matrices: Float32Array, private readonly levels: Level[], private readonly radius: number, private readonly lift: number, private readonly colors?: Color[]) {
    const count = matrices.length / 16
    this.used = levels.map(() => 0)
    this.meshes = levels.map((level) => {
      const mesh = new InstancedMesh(level.geometry, level.material, count)
      mesh.frustumCulled = false
      mesh.castShadow = level.shadow ?? true
      mesh.receiveShadow = true
      if (level.depth) mesh.customDepthMaterial = level.depth
      if (level.mirrored) mesh.layers.enable(MIRRORED)
      if (colors) mesh.setColorAt(0, new Color(1, 1, 1))
      mesh.count = 0
      mesh.matrixAutoUpdate = false
      scene.add(mesh)
      return mesh
    })
  }

  update(camera: PerspectiveCamera) {
    camera.getWorldDirection(forward)
    if (this.eye.distanceToSquared(camera.position) < 4 && this.look.dot(forward) > 0.9985) return
    this.eye.copy(camera.position)
    this.look.copy(forward)
    frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    const { matrices, levels, meshes, used } = this, last = levels.at(-1)!.until
    used.fill(0)
    for (let i = 0; i < matrices.length; i += 16) {
      const x = matrices[i + 12], y = matrices[i + 13], z = matrices[i + 14], distance = Math.hypot(x - camera.position.x, z - camera.position.z)
      if (distance > last) continue
      const scale = matrices[i + 5]
      if (distance > SHADOW_KEEP) {
        sphere.center.set(x, y + this.lift * scale, z)
        sphere.radius = this.radius * scale + 3 + distance * 0.06 // slack for the turns between two updates
        if (!frustum.intersectsSphere(sphere)) continue
      }
      let k = 0
      while (distance > levels[k].until) k++
      const at = used[k]++
      ;(meshes[k].instanceMatrix.array as Float32Array).set(matrices.subarray(i, i + 16), at * 16)
      if (this.colors) meshes[k].setColorAt(at, this.colors[i / 16])
    }
    meshes.forEach((mesh, k) => {
      mesh.count = used[k]
      mesh.visible = used[k] > 0
      if (!used[k]) return
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, used[k] * 16)
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    })
  }
}

/** Placement as a matrix: x, y, z, clockwise heading and scale; `tilt` lifts the nose. */
export function place(out: Float32Array, at: number, x: number, y: number, z: number, heading: number, scale = 1, stretch = 1, tilt = 0) {
  const c = Math.cos(heading) * scale, s = Math.sin(heading) * scale, k = Math.cos(tilt), q = Math.sin(tilt)
  out.set([c, 0, s, 0, -s * q * stretch, scale * stretch * k, c * q * stretch, 0, -s * k, -q * scale, c * k, 0, x, y, z, 1], at * 16)
}
