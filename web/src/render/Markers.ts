/** Rings of light on the ground, where a job starts or somebody is waiting, and the cash machines they stand at. */
import { AdditiveBlending, BoxGeometry, Color, CylinderGeometry, DoubleSide, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, ShaderMaterial, Vector3, type Scene } from 'three'
import type { Ground } from '../game/Handling'
import { distance, type Point } from '../game/Roads'

const MOST = 24
const matrix = new Matrix4(), color = new Color(), scale = new Vector3()

export interface Marker extends Point { color: string; /** Radius in metres. */ r: number; /** A floating arrow points at it from above. */ arrow?: boolean; y?: number }

export class Markers {
  private readonly rings = new InstancedMesh(
    new CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0),
    new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
      uniforms: { time: { value: 0 } },
      vertexShader: 'varying vec2 at; varying vec3 tint; void main() { at = uv; tint = instanceColor; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 at; varying vec3 tint; uniform float time; void main() { float fade = pow(1.0 - at.y, 2.2); float line = smoothstep(0.06, 0.0, at.y) * 1.4; gl_FragColor = vec4(tint * (fade * (0.62 + 0.12 * sin(time * 2.6)) + line), 1.0); }',
    }), MOST)
  private readonly arrows = new InstancedMesh(new OctahedronGeometry(0.34).scale(1, 1.5, 1), new MeshBasicMaterial(), MOST)
  private readonly boxes = new InstancedMesh(new BoxGeometry(0.72, 1.7, 0.5).translate(0, 0.85, 0), new MeshStandardMaterial({ color: '#1c4f8f', roughness: 0.45, metalness: 0.2 }), 12)
  private readonly screens = new InstancedMesh(new BoxGeometry(0.46, 0.34, 0.02).translate(0, 1.28, -0.255), new MeshBasicMaterial({ color: new Color('#8fe0ff').multiplyScalar(1.5) }), 12)
  constructor(scene: Scene, private readonly ground: Ground) {
    for (const mesh of [this.rings, this.arrows, this.boxes, this.screens]) {
      mesh.frustumCulled = false
      mesh.count = 0
      scene.add(mesh)
    }
    for (const mesh of [this.rings, this.arrows]) mesh.setColorAt(0, color)
    this.boxes.castShadow = this.boxes.receiveShadow = true
  }
  /** Cash machines stand with their back to the wall. */
  machines(list: (Point & { heading: number })[]) {
    this.boxes.count = this.screens.count = 0
    for (const at of list) {
      matrix.makeRotationY(-at.heading).setPosition(at.x, this.ground.rise(at.x, at.z, 0) + this.ground.height(at.x, at.z, 0), at.z)
      for (const mesh of [this.boxes, this.screens]) mesh.setMatrixAt(mesh.count++, matrix)
    }
    for (const mesh of [this.boxes, this.screens]) mesh.instanceMatrix.needsUpdate = true
  }
  update(time: number, player: Point, list: Marker[]) {
    this.rings.count = this.arrows.count = 0
    ;(this.rings.material as ShaderMaterial).uniforms.time.value = time
    for (const at of list) {
      const far = distance(at, player)
      if (far > 700 || this.rings.count === MOST) continue
      const y = this.ground.rise(at.x, at.z, at.y ?? 0) + 0.05
      if (at.r) {
        this.rings.setMatrixAt(this.rings.count, matrix.makeScale(at.r, Math.min(26, 1.1 + at.r * 0.25 + far / 22), at.r).setPosition(at.x, y, at.z))
        this.rings.setColorAt(this.rings.count++, color.set(at.color))
      }
      if (at.arrow) {
        const size = Math.min(5, 1 + far / 60)
        this.arrows.setMatrixAt(this.arrows.count, matrix.makeRotationY(time * 1.8).scale(scale.setScalar(size)).setPosition(at.x, y + 2.3 + size * 0.5 + 0.12 * Math.sin(time * 4), at.z))
        this.arrows.setColorAt(this.arrows.count++, color.set(at.color).multiplyScalar(2.2))
      }
    }
    for (const mesh of [this.rings, this.arrows]) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    }
  }
}
