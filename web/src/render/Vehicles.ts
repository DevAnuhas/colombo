import {
  Color, DoubleSide, DynamicDrawUsage, FrontSide, Frustum, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, Sphere, Vector3,
  type BufferGeometry, type PerspectiveCamera, type Scene,
} from 'three'
import { bike, handling, type Car, type Ground, type Kind } from '../game/Handling'
import { contactShade } from '../world/model'
import type { Garage, Part, VehicleModel } from './models'
import type { Seat } from './People'

const NEAR = 46 // metres from the camera; beyond, one coarse mesh with dark windows does
const MOST = 72 // of a kind at once
const parts: Part[] = ['body', 'glass', 'wheel', 'steer', 'far']

/**
 * The atlas holds the colour, and next to it (R) how much of the owner's paint shows, (G) roughness and (B) metal. Vertices carry
 * ambient occlusion and what kind of lamp they are, over 8. `state` is how hard this one brakes and which strobe is lit.
 */
function paintwork(skin: MeshStandardMaterial, glass: boolean) {
  const { map, roughnessMap, normalMap } = skin
  const material = new MeshStandardMaterial({ map, roughnessMap, normalMap, side: glass ? FrontSide : DoubleSide, transparent: glass, depthWrite: !glass, envMapIntensity: glass ? 1.5 : 1 })
  for (const texture of [map, roughnessMap, normalMap]) if (texture) texture.anisotropy = 4
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 _finish;\nattribute vec2 state;\nvarying vec2 vFinish;\nvarying vec2 vState;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish = _finish; vState = state;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFinish;\nvarying vec2 vState;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec4 orm = texture2D(roughnessMap, vRoughnessMapUv);
        #ifdef USE_COLOR
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, orm.r);
        #endif`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(orm.g, min(orm.g, 0.15), orm.r);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = orm.b;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        int lamp = int(vFinish.y * 8.0 + 0.5);
        vec3 lens = diffuseColor.rgb;
        if (lamp == 1) totalEmissiveRadiance += (0.12 + lens) * vec3(1.0, 0.86, 0.62) * (0.18 + night * 7.0);
        if (lamp == 2) totalEmissiveRadiance += (0.05 + lens) * vec3(1.0, 0.12, 0.08) * (0.25 + 2.2 * night + 9.0 * vState.x);
        if (lamp == 3) totalEmissiveRadiance += lens * (0.12 + night * 0.5);
        if (lamp >= 4) totalEmissiveRadiance += lens * (int(vState.y + 0.5) == lamp ? 16.0 : 0.1);
        totalEmissiveRadiance += lens * (0.115 * night);`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vFinish.x;\nreflectedLight.indirectSpecular *= vFinish.x * vFinish.x;\nreflectedLight.directSpecular *= smoothstep(0.1, 0.5, vFinish.x);')
    if (glass) shader.fragmentShader = shader.fragmentShader
      // Reflections stay as strong as they are, however clear the pane.
      .replace('#include <opaque_fragment>', 'float shine = dot(totalSpecular, vec3(0.333));\ndiffuseColor.a = clamp(0.24 + shine, 0.0, 1.0);\noutgoingLight = (totalDiffuse * 0.24 + totalSpecular) / diffuseColor.a;\n#include <opaque_fragment>')
  }
  material.customProgramCacheKey = () => `paintwork${glass ? '-glass' : ''}`
  return material
}

class Batch {
  readonly meshes = {} as Partial<Record<Part, InstancedMesh>>
  private readonly states = {} as Partial<Record<Part, InstancedBufferAttribute>>
  constructor(scene: Scene, readonly model: VehicleModel) {
    const solid = paintwork(model.skin, false), clear = paintwork(model.skin, true)
    for (const part of parts) {
      const geometry: BufferGeometry | undefined = model.parts[part]
      if (!geometry) continue
      const room = MOST * (part === 'wheel' ? model.hubs.length : 1)
      const mesh = new InstancedMesh(geometry, part === 'glass' ? clear : solid, room)
      const state = new InstancedBufferAttribute(new Float32Array(room * 2), 2)
      geometry.setAttribute('state', state)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      state.setUsage(DynamicDrawUsage)
      mesh.setColorAt(0, white)
      mesh.frustumCulled = false
      mesh.castShadow = part !== 'glass'
      mesh.receiveShadow = part !== 'glass'
      mesh.count = 0
      scene.add(mesh)
      this.meshes[part] = mesh
      this.states[part] = state
    }
  }
  put(part: Part, matrix: Matrix4, color: Color, brake: number, strobe: number) {
    const mesh = this.meshes[part]
    if (!mesh || mesh.count === mesh.instanceMatrix.count) return
    mesh.setMatrixAt(mesh.count, matrix)
    mesh.setColorAt(mesh.count, color)
    this.states[part]!.setXY(mesh.count++, brake, strobe)
  }
  begin() {
    for (const part of parts) if (this.meshes[part]) this.meshes[part].count = 0
  }
  finish() {
    for (const part of parts) {
      const mesh = this.meshes[part]
      if (!mesh) continue
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = this.states[part]!.needsUpdate = true
    }
  }
}

interface Pose { travel: number; steer: number; pitch: number; lean: number; speed: number; body: Matrix4; level: number; seen: boolean }
const white = new Color('#ffffff')
const chassis = new Matrix4(), body = new Matrix4(), fork = new Matrix4(), wheel = new Matrix4(), turn = new Matrix4(), size = new Vector3()
const place = new Matrix4(), pivot = new Vector3(), spot = new Vector3()
const clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))
/** These steer with bars that carry the front wheel along. */
const barred = (kind: Kind) => kind === 'tuktuk' || bike(kind)

/** Draws every vehicle there is: traffic, parked, patrols and the player's. */
export class Vehicles {
  private readonly batches: Record<Kind, Batch>
  private readonly poses = new Map<number, Pose>()
  private readonly colors = new Map<string, Color>()
  private readonly shade: InstancedMesh
  private readonly frustum = new Frustum()
  private readonly sphere = new Sphere()
  private camera!: PerspectiveCamera
  constructor(scene: Scene, private ground: Ground, garage: Garage) {
    this.batches = Object.fromEntries(Object.entries(garage).map(([kind, model]) => [kind, new Batch(scene, model)])) as Record<Kind, Batch>
    const patch = contactShade()
    this.shade = new InstancedMesh(patch.geometry, patch.material, 128)
    this.shade.frustumCulled = false
    scene.add(this.shade)
  }

  begin(camera: PerspectiveCamera) {
    this.camera = camera
    this.frustum.setFromProjectionMatrix(turn.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const batch of Object.values(this.batches)) batch.begin()
    this.shade.count = 0
    for (const pose of this.poses.values()) pose.seen = false
  }

  /** `id` tells vehicles apart from frame to frame. */
  draw(id: number, car: Car, dt: number, flashing = false) {
    const { kind, x, y, z } = car, spec = handling[kind], batch = this.batches[kind], { model } = batch, { ground, camera } = this
    let pose = this.poses.get(id)
    if (!pose) this.poses.set(id, (pose = { travel: 0, steer: car.steer, pitch: 0, lean: 0, speed: car.speed, body: new Matrix4(), level: 0, seen: true }))
    pose.seen = true

    const away = Math.hypot(x - camera.position.x, z - camera.position.z), reach = spec.span + spec.radius
    this.sphere.center.set(x, ground.rise(x, z, y) + 1, z)
    this.sphere.radius = reach + 0.6
    const visible = this.frustum.intersectsSphere(this.sphere)
    pose.level = visible ? (away < NEAR ? 2 : 1) : away < 60 ? 1 : 0 // out of sight, but its shadow may not be
    if (!pose.level) return

    const dx = Math.sin(car.heading), dz = -Math.cos(car.heading), d = spec.base / 2
    const height = (f: number) => ground.rise(x + f * dx, z + f * dz, y) + ground.height(x + f * dx, z + f * dz, y)
    const a = height(d), b = height(-d), ease = Math.min(1, dt * 8), leans = bike(kind)
    const push = (car.speed - pose.speed) / Math.max(dt, 0.01), pull = (car.speed * car.speed * Math.tan(car.steer)) / spec.base
    pose.steer += (car.steer - pose.steer) * Math.min(1, dt * 14)
    pose.pitch += (clamp(push * 0.004, 0.09 / spec.base) - pose.pitch) * ease
    pose.lean += (clamp(pull * (leans ? -0.039 : 0.01), leans ? 0.43 : 0.085) - pose.lean) * ease
    pose.speed = car.speed
    pose.travel = (pose.travel + dt * car.speed) % (model.r * 2 * Math.PI)

    chassis.makeRotationY(-car.heading).multiply(turn.makeRotationX(Math.atan2(a - b, spec.base))).setPosition(x, (a + b) / 2, z)
    turn.copy(chassis).scale(size.set(spec.radius * 1.42, 1, reach * 1.16))
    turn.elements[13] += 0.022
    this.shade.setMatrixAt(this.shade.count++, turn)
    if (leans) chassis.multiply(turn.makeRotationZ(pose.lean))
    body.copy(chassis).multiply(turn.makeRotationX(pose.pitch))
    if (!leans) body.multiply(turn.makeRotationZ(pose.lean))
    pose.body.copy(body)

    let color = this.colors.get(car.color)
    if (!color) this.colors.set(car.color, (color = new Color(car.color)))
    const brake = car.braking ? 1 : 0, strobe = flashing ? 4 + (Math.floor(performance.now() / 125) % 2) : 0
    if (pose.level === 1) return batch.put('far', body, color, brake, strobe)
    batch.put('body', body, color, brake, strobe)
    batch.put('glass', body, color, brake, strobe)
    const bars = barred(kind), angle = -pose.steer * (bars ? 1 : 7)
    fork.makeRotationAxis(model.axis, angle).setPosition(model.pivot)
    batch.put('steer', wheel.multiplyMatrices(body, fork), color, brake, strobe)
    for (const { at, front } of model.hubs) {
      if (front && bars) wheel.multiplyMatrices(chassis, fork).multiply(turn.makeTranslation(at.x - model.pivot.x, at.y - model.pivot.y, at.z - model.pivot.z))
      else {
        wheel.copy(chassis).multiply(turn.makeTranslation(at.x, at.y, at.z))
        if (front) wheel.multiply(turn.makeRotationY(-pose.steer))
      }
      wheel.multiply(turn.makeRotationX(-pose.travel / model.r))
      if (at.x < -0.01) wheel.multiply(turn.makeRotationY(Math.PI)) // only the right one is modelled
      batch.put('wheel', wheel, color, 0, 0)
    }
  }

  /** Where somebody sits this frame, unless nobody could see them there: from afar the windows are dark. */
  seat(id: number, kind: Kind, name: string): Seat | null {
    const pose = this.poses.get(id), { model } = this.batches[kind], at = model.seats.get(name), bars = barred(kind)
    if (!pose?.seen || !at || !(bars ? pose.level : pose.level === 2)) return null
    place.multiplyMatrices(pose.body, at)
    // Nobody lets go of a wheel, however far it turns.
    return { matrix: place, helm: { pivot: pivot.copy(model.pivot).sub(spot.setFromMatrixPosition(at)), axis: model.axis, angle: bars ? -pose.steer : clamp(pose.steer * -7, 1.1) } }
  }

  /** Forget how everybody was leaning and rolling, so that the same drive looks the same again. */
  rest() {
    this.poses.clear()
  }

  finish() {
    for (const batch of Object.values(this.batches)) batch.finish()
    this.shade.visible = this.shade.count > 0
    this.shade.instanceMatrix.needsUpdate = true
    for (const [id, pose] of this.poses) if (!pose.seen) this.poses.delete(id)
  }
}
