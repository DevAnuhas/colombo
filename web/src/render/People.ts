import {
  BoxGeometry, Color, DataTexture, DynamicDrawUsage, FloatType, Frustum, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, MeshDepthMaterial, MeshStandardMaterial, NearestFilter,
  RGBAFormat, Sphere, Vector3, type BufferGeometry, type Material, type PerspectiveCamera, type Scene, type WebGLProgramParametersWithUniforms,
} from 'three'
import type { Kind } from '../game/Handling'
import { contactShade } from '../world/model'
import type { Crowd } from './models'
import { driving, riding, sit, type Helm } from './seating'
import { Skeleton, type Clip } from './Skeleton'
import { act, pistol, type Act } from './acting'
import { looks, persona, type Look, type Persona, type Role } from './wardrobe'

const NEAR = 15 // metres from the camera, through a normal lens; beyond, a tenth of the triangles does
const MOST = 224 // people at once
const BONES = 22, WIDE = BONES * 3 + 3 // texels of a row: three for each bone, then the two dyes and the skin

/** What puts a vertex where its bones are. The poses are one row of `poses` for each person. */
const skinning = /* glsl */ `
  vec4 boneX = vec4(0.0), boneY = vec4(0.0), boneZ = vec4(0.0);
  float whole = 0.0;
  for (int i = 0; i < 4; i++) {
    float share = max(0.0, fract(_bones[i]) - 0.005);
    ivec2 at = ivec2(int(_bones[i]) * 3, int(row));
    boneX += share * texelFetch(poses, at, 0);
    boneY += share * texelFetch(poses, at + ivec2(1, 0), 0);
    boneZ += share * texelFetch(poses, at + ivec2(2, 0), 0);
    whole += share;
  }
  vec4 rest = vec4(position, whole);
  vec3 posed = vec3(dot(boneX.xyz, position) + boneX.w, dot(boneY.xyz, position) + boneY.w, dot(boneZ.xyz, position) + boneZ.w) / whole;`
const inputs = '#include <common>\nuniform highp sampler2D poses;\nattribute vec4 _bones;\nattribute float row;'

function bend(material: Material, poses: DataTexture, more?: (shader: WebGLProgramParametersWithUniforms) => void) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.poses = { value: poses }
    shader.vertexShader = shader.vertexShader.replace('#include <common>', inputs)
    if (more) more(shader)
    else shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `${skinning}\nvec3 transformed = posed;`)
  }
  material.customProgramCacheKey = () => `people${more ? '' : '-shadow'}`
  return material
}

/** The picture's alpha says from a half to one how much of the dye shows. Vertices carry occlusion, which dye that is and roughness. */
function fabric({ map, normalMap }: MeshStandardMaterial, poses: DataTexture) {
  for (const texture of [map, normalMap]) if (texture) texture.anisotropy = 4
  return bend(new MeshStandardMaterial({ map, normalMap }), poses, (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 _surface;\nvarying vec2 vSurface;\nvarying vec3 vDye;')
      .replace('#include <beginnormal_vertex>', `${skinning}
        vec3 objectNormal = vec3(dot(boneX.xyz, normal), dot(boneY.xyz, normal), dot(boneZ.xyz, normal));
        int zone = int(_surface.y + 0.5);
        vSurface = _surface.xz;
        vDye = zone == 3 ? vec3(1.0) : texelFetch(poses, ivec2(${BONES * 3} + (zone == 0 ? 2 : zone - 1), int(row)), 0).rgb;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = posed;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurface;\nvarying vec3 vDye;')
      .replace('#include <color_fragment>', 'diffuseColor = vec4(diffuseColor.rgb * mix(vec3(1.0), vDye, clamp(diffuseColor.a * 2.0 - 1.0, 0.0, 1.0)), 1.0);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * (0.115 * night);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vSurface.x;\nreflectedLight.indirectSpecular *= vSurface.x * vSurface.x;')
  }) as MeshStandardMaterial
}

class Batch {
  private readonly rows: InstancedBufferAttribute
  readonly mesh: InstancedMesh
  constructor(scene: Scene, geometry: BufferGeometry, material: Material, shadow: Material) {
    this.mesh = new InstancedMesh(geometry, material, MOST)
    this.rows = new InstancedBufferAttribute(new Float32Array(MOST), 1)
    geometry.setAttribute('row', this.rows)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.rows.setUsage(DynamicDrawUsage)
    this.mesh.customDepthMaterial = shadow
    this.mesh.castShadow = this.mesh.receiveShadow = true
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    scene.add(this.mesh)
  }
  put(matrix: Matrix4, row: number) {
    this.mesh.setMatrixAt(this.mesh.count, matrix)
    this.rows.setX(this.mesh.count++, row)
  }
  finish() {
    this.mesh.visible = this.mesh.count > 0
    if (this.mesh.visible) this.mesh.instanceMatrix.needsUpdate = this.rows.needsUpdate = true
  }
}

/** Somebody on foot. `air` is how high off the ground they are. */
export interface Walker { x: number; y: number; z: number; heading: number; speed: number; air?: number; act?: Act }
export interface Seat { matrix: Matrix4; helm: Helm }
interface Life {
  who: Persona
  dyes: number[]
  /** Rounds of the gait and of everything else, and how much each of them shows. */
  round: number
  clock: number
  speed: number
  walks: number
  flies: number
  glance: number
  seen: boolean
}

/** Rounds of a gait a second: people take longer steps to go faster, but also more of them. */
const cadence = (speed: number) => (speed < 1.2 ? 0.8 : speed < 2.2 ? 0.8 + 0.28 * (speed - 1.2) : Math.min(1.5, 1.08 + 0.13 * (speed - 2.2)))
const place = new Matrix4(), scaled = new Matrix4(), held = new Matrix4(), carried = new Matrix4(), size = new Vector3(), color = new Color()

/** Draws everybody there is: on the pavement, behind a wheel and on the back seat. */
export class People {
  private readonly body: Skeleton
  private readonly rows = new Float32Array(MOST * WIDE * 4)
  private readonly poses = new DataTexture(this.rows, WIDE, MOST, RGBAFormat, FloatType)
  private readonly batches: Record<Look, { near: Batch; far: Batch }>
  private readonly lives = new Map<number, Life>()
  private readonly shade: InstancedMesh
  private readonly phones = new InstancedMesh(new BoxGeometry(0.072, 0.009, 0.15).rotateY(0.6), new MeshStandardMaterial({ color: '#101114', roughness: 0.25 }), 32)
  private readonly guns = new InstancedMesh(pistol(), new MeshStandardMaterial({ color: '#15161a', roughness: 0.38, metalness: 0.6 }), 24)
  private readonly bags = new InstancedMesh(new BoxGeometry(0.2, 0.28, 0.44), new MeshStandardMaterial({ color: '#2b2f26', roughness: 0.9 }), 4)
  private readonly frustum = new Frustum()
  private readonly sphere = new Sphere(new Vector3(), 1.3)
  private camera!: PerspectiveCamera
  private near = NEAR
  private count = 0
  constructor(scene: Scene, { motion, models }: Crowd) {
    this.body = new Skeleton(motion)
    if (motion.bones.length !== BONES) throw new Error('motion.json has other bones.')
    this.poses.minFilter = this.poses.magFilter = NearestFilter
    const shadow = bend(new MeshDepthMaterial(), this.poses)
    this.batches = Object.fromEntries(Object.entries(models).map(([look, { near, far, skin }]) => {
      const material = fabric(skin, this.poses)
      return [look, { near: new Batch(scene, near, material, shadow), far: new Batch(scene, far, material, shadow) }]
    })) as Record<Look, { near: Batch; far: Batch }>
    const patch = contactShade()
    this.shade = new InstancedMesh(patch.geometry, patch.material, MOST)
    this.shade.frustumCulled = false
    for (const prop of [this.phones, this.guns, this.bags]) {
      prop.frustumCulled = false
      prop.castShadow = true
    }
    scene.add(this.shade, this.phones, this.guns, this.bags)
  }

  begin(camera: PerspectiveCamera) {
    this.camera = camera
    this.near = (NEAR * Math.tan(Math.PI / 6)) / Math.tan(MathUtils.degToRad(camera.fov / 2))
    this.frustum.setFromProjectionMatrix(place.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    for (const { near, far } of Object.values(this.batches)) near.mesh.count = far.mesh.count = 0
    for (const life of this.lives.values()) life.seen = false
    this.count = this.shade.count = this.phones.count = this.guns.count = this.bags.count = 0
  }

  /** `id` tells people apart from frame to frame. Who they are only depends on `as` and on their role. */
  private life(id: number, role: Role | 'player' | 'officer', as = id) {
    let life = this.lives.get(id)
    if (!life) {
      const who = persona(as, role), rgb = (dye: string) => [...color.set(dye).toArray(), 1]
      life = { who, dyes: [...rgb(who.dyes[0]), ...rgb(who.dyes[1]), ...who.skin, 1], round: (as * 0.37) % 1, clock: Math.abs(as * 1.7) % 60, speed: 0, walks: 0, flies: 0, glance: 0, seen: true }
      this.lives.set(id, life)
    }
    life.seen = true
    return life
  }

  /** How far this place is from the camera, or nothing if neither it nor its shadow is in the picture. */
  private away(x: number, y: number, z: number) {
    const { position } = this.camera, far = Math.hypot(x - position.x, y - position.y, z - position.z)
    this.sphere.center.set(x, y, z)
    return far < 30 || this.frustum.intersectsSphere(this.sphere) ? far : null
  }

  private put(life: Life, matrix: Matrix4, near: boolean) {
    const offset = this.count * WIDE * 4
    this.body.write(this.rows, offset)
    this.rows.set(life.dyes, offset + BONES * 12)
    scaled.copy(matrix).scale(size.setScalar(life.who.scale))
    this.batches[life.who.look][near ? 'near' : 'far'].put(scaled, this.count++)
  }

  walk(id: number, role: Role | 'player' | 'officer', { x, y, z, heading, speed, air = 0, act: does }: Walker, dt: number, as = id) {
    const life = this.life(id, role, as), { who } = life, { tracks } = this.body, ease = Math.min(1, dt * 9)
    life.speed += (speed - life.speed) * ease
    life.walks += ((Math.abs(speed) > 0.05 ? 1 : 0) - life.walks) * ease
    life.flies += ((air > 0.04 ? 1 : 0) - life.flies) * Math.min(1, dt * 14)
    life.clock += dt
    // Between walking and running the stride grows, and the mix of both makes one of any length.
    const pace = Math.abs(life.speed) / who.scale, length = pace / cadence(pace)
    const short = tracks[who.gait].speed * tracks[who.gait].seconds, long = tracks.jog.speed * tracks.jog.seconds
    const runs = MathUtils.clamp((length - short) / (long - short), 0, 1)
    life.round += (Math.sign(life.speed) * dt * pace) / (short + (long - short) * runs)
    const away = this.away(x, y + 0.9, z)
    if (away === null || this.count === MOST) return
    const { body } = this, stands = 1 - life.walks, grounded = 1 - life.flies, pause = does ? (does.phone ? 'phone' : 'idle') : who.pause
    body.begin(looks[who.look])
    body.add(pause, life.clock / tracks[pause].seconds, stands * grounded)
    body.add(who.gait, life.round, life.walks * (1 - runs) * grounded)
    body.add('jog', life.round, life.walks * runs * grounded)
    body.add('air', life.clock / tracks.air.seconds, life.flies)
    body.settle()
    const calls = pause === 'phone' && stands > 0.5
    if (calls) body.listen()
    place.makeRotationY(-heading).setPosition(x, y + air, z)
    if (does) act(body, does, place)
    this.put(life, place, away < this.near)
    if (calls && away < this.near && this.phones.count < 32)
      this.phones.setMatrixAt(this.phones.count++, held.multiplyMatrices(scaled, body.carried('hand_r', 0.085, -0.036, -0.012, carried)))
    if (does?.gun) this.arm()
    if (does?.bag && this.bags.count < 4) this.bags.setMatrixAt(this.bags.count++, held.multiplyMatrices(scaled, body.carried('hand_l', -0.24, 0, 0, carried)))
    const flat = does?.fall ? 1 + does.fall * 1.6 : 1
    place.makeRotationY(-heading).setPosition(x, y + 0.02, z)
    if (does?.fall) place.multiply(held.makeTranslation(0, 0, (does.back ? 0.8 : -0.8) * does.fall))
    this.shade.setMatrixAt(this.shade.count++, place.scale(size.set(0.36, 1, 0.3 * flat)))
  }
  /** Put a pistol in the right hand of whoever was drawn last. */
  private arm() {
    if (this.guns.count < 24) this.guns.setMatrixAt(this.guns.count++, held.multiplyMatrices(scaled, this.body.carried('hand_r', 0.09, -0.03, -0.01, carried)))
  }

  /** `helm` for whoever drives. `aside` moves them along a bench. Passengers without a word to say look out of the window. */
  sit(id: number, role: Role | 'player' | 'officer', kind: Kind, seat: Seat, dt: number, drives: boolean, aside = 0, does?: Act, as = id) {
    const life = this.life(id, role, as), { body } = this, { who } = life, { elements } = seat.matrix
    life.clock += dt
    const away = this.away(elements[12], elements[13] + 0.4, elements[14])
    if (away === null || this.count === MOST) return
    const spot = (drives ? driving : riding)[kind], clip: Clip = !drives && id % 3 === 0 ? 'chat' : spot.clip
    const look = drives ? -seat.helm.angle * 0.3 : Math.sin(life.clock * 0.21 + id) * 0.5
    life.glance += (MathUtils.clamp(look, -0.6, 0.6) - life.glance) * Math.min(1, dt * 3)
    body.begin(looks[who.look])
    body.add(clip, life.clock / body.tracks[clip].seconds, 1)
    sit(body, spot, who.scale, aside, life.glance, drives ? seat.helm : undefined)
    if (does) act(body, does, seat.matrix)
    this.put(life, seat.matrix, away < this.near)
    if (does?.gun) this.arm()
  }

  /** Forget what everybody was doing, so that the same scene looks the same again. */
  rest() {
    this.lives.clear()
  }

  finish() {
    this.poses.needsUpdate = this.count > 0
    for (const { near, far } of Object.values(this.batches)) {
      near.finish()
      far.finish()
    }
    for (const mesh of [this.shade, this.phones, this.guns, this.bags]) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = true
    }
    for (const [id, life] of this.lives) if (!life.seen) this.lives.delete(id)
  }
}
