import { Color, Vector3, Mesh, InstancedMesh, Matrix4, type Scene } from 'three'
import { contactShade, Model, modelMaterial, rounded } from '../world/model'
import type { AssetRegistry } from './AssetRegistry'

const skin = { color: '#995431' },
  hair = { color: '#1d1516' },
  cloth = { color: '#ffffff', paint: true },
  denim = { color: '#253249' }
const palette = ['#117c82', '#e1a83e', '#be374e', '#eae6dc', '#477abc', '#8566a3', '#234959', '#dc7341']
const shadowSize = new Vector3(0.39, 1, 0.32)
const transform = new Matrix4(),
  pose = new Matrix4(),
  joint = new Matrix4(),
  base = new Matrix4()

function anatomy(coarse: boolean) {
  // Local origin at each joint. Forearms and lower legs hinge independently.
  const torso = new Model(coarse)
  const shirt = [
    [-0.035, 0.374, 0.254],
    [0.018, 0.38, 0.26],
    [0.15, 0.342, 0.242],
    [0.32, 0.392, 0.28],
    [0.435, 0.438, 0.244],
    [0.49, 0.411, 0.218],
    [0.549, 0.155, 0.133],
  ]
  torso.loft(
    shirt.map(([y, w, d]) => rounded(w, -d / 2, d / 2, 0, 0.095, 4).map(([x, k]) => [x, y, -k] as [number, number, number])),
    cloth,
  )
  torso.ball(0.18, [0, 0, 0], denim, [1, 0.68, 0.74])
  torso.cylinder(0.072, 0.084, 0.14, [0, 0.58, 0], skin)
  torso.ball(0.135, [0, 0.72, -0.013], skin, [0.88, 1.21, 0.98], 16)
  torso.ball(0.14, [0, 0.78, 0.015], hair, [0.93, 0.99, 1.02], 16)
  torso.ball(0.09, [0, 0.68, 0.069], hair, [1.26, 1.09, 0.74])
  if (!coarse)
    for (let i = 0; i < 13; i++) {
      const a = (2 * Math.PI * i) / 13
      torso.ball(0.056, [Math.cos(a) * 0.084, 0.856 + 0.008 * Math.sin(3 * a), Math.sin(a) * 0.091], hair, [0.77, 0.95, 0.92], 7)
    }
  if (!coarse) {
    torso.ball(0.03, [0, 0.689, -0.139], skin, [0.65, 1, 0.76])
    torso.cylinder(0.1, 0.11, 0.035, [0, 0.546, 0], { color: '#ede4ce' })
    for (const s of [-1, 1]) {
      torso.ball(0.03, [s * 0.116, 0.698, 0], skin, [0.61, 1.38, 0.93])
      torso.ball(0.012, [s * 0.046, 0.72, -0.134], hair)
      torso.box([0.039, 0.011, 0.016], [s * 0.045, 0.75, -0.126], hair)
      torso.box([0.04, 0.025, 0.15], [s * 0.105, 0.015, 0.054], { color: '#27232a' })
    }
  }
  const arm = new Model(coarse)
    .ball(0.09, [0, -0.084, 0], cloth, [1, 1.76, 1.02])
    .cylinder(0.082, 0.081, 0.1, [0, -0.176, 0], cloth)
    .cylinder(0.062, 0.053, 0.145, [0, -0.252, 0], skin)
  const forearm = new Model(coarse).cylinder(0.055, 0.038, 0.26, [0, -0.11, 0], skin).ball(0.052, [0, -0.276, 0], skin, [0.8, 1.44, 1])
  const thigh = new Model(coarse).cylinder(0.102, 0.074, 0.421, [0, -0.19, 0], denim).ball(0.08, [0, -0.395, 0], denim)
  const calf = new Model(coarse)
    .cylinder(0.076, 0.055, 0.396, [0, -0.19, 0], denim)
    .ball(0.09, [0, -0.414, -0.05], { color: '#ebdfcc' }, [0.85, 0.71, 1.59])
    .box([0.138, 0.032, 0.237], [0, -0.46, -0.05], { color: '#312f35' })
  return [torso, arm, forearm, thigh, calf].map((m) => m.build())
}

function daypack() {
  const pack = new Model(),
    fabric = { color: '#202b37' },
    trim = { color: '#444951' },
    leather = { color: '#a5683c' }
  const pouch = (w: number, y: number, h: number, z: number, depth: number) =>
    pack.loft(
      [
        rounded(w - 0.03, y, y + h, z, 0.048),
        rounded(w, y, y + h, z + 0.035, 0.053),
        rounded(w - 0.02, y + 0.018, y + h - 0.018, z + depth, 0.048),
      ],
      fabric,
    )
  pouch(0.332, 0.035, 0.439, 0.092, 0.156)
  pouch(0.275, 0.048, 0.173, 0.22, 0.086)
  for (const s of [-1, 1]) {
    pack.tube(
      [
        [s * 0.15, 0.13, 0.147],
        [s * 0.18, 0.34, 0.1],
        [s * 0.133, 0.533, 0.026],
        [s * 0.134, 0.478, -0.106],
        [s * 0.154, 0.24, -0.106],
        [s * 0.192, 0.16, 0],
        [s * 0.136, 0.14, 0.137],
      ],
      0.025,
      trim,
      7,
      20,
    )
    pack.box([0.029, 0.052, 0.012], [s * 0.108, 0.204, 0.308], leather)
  }
  pack.box([0.236, 0.009, 0.012], [0, 0.193, 0.304], trim)
  pack.box([0.084, 0.04, 0.012], [0, 0.351, 0.252], leather)
  pack.box([0.052, 0.006, 0.013], [0, 0.351, 0.253], fabric)
  pack.tube(
    [
      [-0.047, 0.451, 0.147],
      [-0.042, 0.496, 0.149],
      [0.042, 0.496, 0.149],
      [0.047, 0.451, 0.147],
    ],
    0.009,
    fabric,
  )
  const mesh = new Mesh(pack.build(), modelMaterial())
  mesh.matrixAutoUpdate = false
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

export interface Person {
  x: number
  z: number
  heading: number
  speed: number
  stride: number
}

export class People {
  private readonly near: InstancedMesh[]
  private readonly far: InstancedMesh[]
  private readonly batches: InstancedMesh[]
  private readonly bag = daypack()
  private readonly shade: InstancedMesh
  private readonly rigs = new Map<number, NonNullable<ReturnType<AssetRegistry['human']>>>()
  private readonly colors = palette.map((c) => new Color(c))
  constructor(
    private scene: Scene,
    private assets: AssetRegistry,
  ) {
    const material = modelMaterial()
    const parts = (coarse: boolean) =>
      anatomy(coarse).map((g) => {
        const part = new InstancedMesh(g, material, 160)
        part.castShadow = part.receiveShadow = true
        return part
      })
    this.near = parts(false)
    this.far = parts(true)
    scene.add(this.bag)
    const patch = contactShade()
    this.shade = new InstancedMesh(patch.geometry, patch.material, 80)
    this.batches = [...this.near, ...this.far, this.shade]
    for (const mesh of this.batches) {
      mesh.frustumCulled = false
      scene.add(mesh)
    }
  }
  begin() {
    this.bag.visible = false
    for (const mesh of this.batches) mesh.count = 0
    for (const rig of this.rigs.values()) rig.root.visible = false
  }
  draw(id: number, actor: Person, y: number, dt: number, close: boolean, air = 0) {
    const { x, z, heading, speed, stride } = actor,
      scale = id ? 0.91 + (id % 7) * 0.022 : 1.03
    base.makeRotationY(-heading).setPosition(x, y + 0.02, z)
    this.shade.setMatrixAt(this.shade.count++, transform.copy(base).scale(shadowSize))
    const key = !id && this.assets.has('player') ? 'player' : id % 2 && this.assets.has('pedestrian-2') ? 'pedestrian-2' : 'pedestrian'
    if (close && this.assets.has(key)) {
      if (!this.rigs.has(id)) {
        const rig = this.assets.human(key)!
        this.rigs.set(id, rig)
        this.scene.add(rig.root)
      }
      const rig = this.rigs.get(id)!
      rig.root.visible = true
      rig.root.position.set(x, y + air, z)
      rig.root.rotation.y = -heading
      rig.update(speed, dt)
      return
    }
    const running = speed > 3,
      swing = air ? 0.5 : Math.min(1, speed) * Math.sin(stride) * (running ? 0.88 : 0.46)
    base
      .makeRotationY(-heading)
      .multiply(transform.makeScale(scale, scale, scale))
      .setPosition(x, y + air + scale * (0.878 + Math.abs(swing) * 0.05), z)
    const part = (i: number, m: Matrix4) => {
      const mesh = (close ? this.near : this.far)[i]
      if (i < 2) mesh.setColorAt(mesh.count, this.colors[id % this.colors.length])
      mesh.setMatrixAt(mesh.count++, m)
    }
    part(
      0,
      pose
        .copy(base)
        .multiply(transform.makeRotationX(running ? -0.17 : -0.04))
        .multiply(transform.makeRotationY(swing * 0.22)),
    )
    if (!id) {
      this.bag.visible = true
      this.bag.matrix.copy(pose)
      this.bag.matrixWorldNeedsUpdate = true
    }
    for (const s of [-1, 1]) {
      pose
        .copy(base)
        .multiply(transform.makeTranslation(s * 0.207, 0.447, running ? -0.07 : 0))
        .multiply(transform.makeRotationZ(s * 0.106))
        .multiply(transform.makeRotationX(-s * swing - 0.11))
      part(1, pose)
      part(
        2,
        joint
          .copy(pose)
          .multiply(transform.makeTranslation(0, -0.311, 0))
          .multiply(transform.makeRotationX(running ? 1.24 : 0.31)),
      )
      pose
        .copy(base)
        .multiply(transform.makeTranslation(s * 0.098, 0, 0))
        .multiply(transform.makeRotationX(s * swing + 0.066))
      part(3, pose)
      const bend = Math.max(0, s * Math.cos(stride)) * Math.min(speed, 3) * 0.4
      part(
        4,
        joint
          .copy(pose)
          .multiply(transform.makeTranslation(0, -0.4, 0))
          .multiply(transform.makeRotationX(-0.11 - bend)),
      )
    }
  }
  finish() {
    for (const mesh of this.batches) {
      mesh.visible = mesh.count > 0
      if (!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  }
}
