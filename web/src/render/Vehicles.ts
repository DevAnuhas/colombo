import { CanvasTexture, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Scene } from 'three'
import { handling, type Car, type Driver, type Kind } from '../game/Handling'
import { createTukTuk, type Ground } from '../ride/tuktuk'
import { bus, busBoards, hatch, lettering, van, wheel } from '../street/fleet'
import { contactShade, Model, modelMaterial } from '../world/model'
import { phase } from '../world/atmosphere'
import { AssetRegistry, wheelRig } from './AssetRegistry'

function scooter() {
  const m = new Model(),
    paint = { color: '#ffffff', rough: 0.21, paint: true },
    dark = { color: '#1a202a' }
  m.box([0.43, 0.1, 1.19], [0, 0.24, 0], dark)
  m.ball(0.33, [0, 0.45, 0.34], paint, [0.93, 0.87, 1.44], 22)
  m.ball(0.3, [0, 0.73, 0.3], dark, [0.78, 0.3, 1.49], 20)
  m.box([0.42, 0.68, 0.14], [0, 0.61, -0.49], paint, [-0.21, 0, 0])
  m.cylinder(0.04, 0.05, 0.84, [0, 0.66, -0.54], dark, [-0.21, 0, 0])
  m.box([0.72, 0.056, 0.063], [0, 1.04, -0.47], dark)
  m.ball(0.14, [0, 1.05, -0.54], paint, [1.5, 1, 0.8]).ball(0.1, [0, 1.05, -0.63], { color: '#ffedcc', glow: 1 }, [1.45, 0.84, 0.6])
  m.box([0.28, 0.092, 0.054], [0, 0.6, 0.79], { color: '#be1616', glow: 2 })
  for (const s of [-1, 1]) {
    m.tube(
      [
        [s * 0.21, 1.05, -0.51],
        [s * 0.34, 1.25, -0.51],
      ],
      0.014,
      dark,
    )
    m.ball(0.08, [s * 0.34, 1.25, -0.51], dark, [1.28, 0.77, 0.55])
  }
  return m.build()
}

function rider() {
  const m = new Model(),
    shirt = { color: '#326583' },
    jeans = { color: '#222c39' },
    helmet = { color: '#13171c', rough: 0.23 }
  m.ball(0.24, [0, 1.07, 0.02], shirt, [1, 1.5, 0.7], 18).ball(0.174, [0, 1.55, -0.06], helmet, [0.94, 1.1, 1.08], 22)
  for (const s of [-1, 1]) {
    m.tube(
      [
        [s * 0.09, 0.84, 0.11],
        [s * 0.21, 0.7, -0.26],
        [s * 0.18, 0.37, -0.16],
      ],
      0.091,
      jeans,
    )
    m.tube(
      [
        [s * 0.17, 1.24, 0],
        [s * 0.31, 1.04, -0.12],
        [s * 0.3, 1.05, -0.47],
      ],
      0.061,
      shirt,
    )
    m.box([0.14, 0.1, 0.29], [s * 0.17, 0.35, -0.2], helmet)
  }
  return new Mesh(m.build(), modelMaterial())
}

function police(body: Group) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 104
  const g = canvas.getContext('2d')!
  g.fillStyle = '#123a82'
  g.fillRect(0, 0, 512, 104)
  g.fillStyle = '#fff'
  g.textAlign = 'center'
  g.font = 'bold 68px Arial'
  g.fillText('SRI LANKA POLICE', 256, 78, 470)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  const badge = new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0x666666 })
  const rear = new Mesh(new PlaneGeometry(1.26, 0.19), badge)
  rear.position.set(0, 1.1, 1.664)
  rear.rotation.x = -0.7
  body.add(rear)
  return [-1, 1].map((side, i) => {
    const sign = new Mesh(new PlaneGeometry(1.95, 0.35), badge)
    sign.position.set(side * 0.84, 0.75, 0.02)
    sign.rotation.y = (side * Math.PI) / 2
    const light = new Mesh(
      new Model().box([0.5, 0.12, 0.26], [side * 0.26, 1.57, 0.28], { color: '#fff' }).build(),
      new MeshBasicMaterial({ color: i ? '#335fff' : '#ff1226' }),
    )
    body.add(sign, light)
    const color = light.material.color.clone()
    return (flash: boolean) => light.material.color.copy(color).multiplyScalar(flash ? 14 : 0.2)
  })
}

function build(kind: Kind, color: string, registry: AssetRegistry, staffed: boolean, passenger: boolean) {
  const spec = handling[kind]
  const glb = registry.instance(kind, (spec.radius + spec.span) * 2, 'z')
  if (!glb && kind === 'tuktuk') return createTukTuk(color, staffed, passenger)
  const root = new Group(),
    body = new Group(),
    brake = { value: 0 },
    material = modelMaterial(brake)
  const patch = contactShade(),
    shade = new Mesh(patch.geometry, patch.material)
  shade.scale.set(spec.radius * 1.42, 1, (spec.span + spec.radius) * 1.16)
  shade.position.y = 0.022
  root.add(body, shade)
  const steer: ((travel: number, turn: number) => void)[] = []
  if (glb) {
    steer.push(wheelRig(glb))
    body.add(glb)
    const headlights: MeshStandardMaterial[] = [],
      rear: MeshStandardMaterial[] = []
    glb.traverse((n) => {
      if (!(n instanceof Mesh) || !(n.material instanceof MeshStandardMaterial)) return
      const name = n.name + ' ' + n.material.name
      const front = /head.?(lamp|light)/i.test(name)
      if (!front && !/brake(?!.*(caliper|disc|pad))|tail.?light/i.test(name)) return
      n.material = n.material.clone()
      n.material.emissive.set(front ? '#fff1ce' : '#ff1f09')
      if (front) headlights.push(n.material)
      else rear.push(n.material)
    })
    steer.push(() => {
      const night = Math.max(0, 1 - Math.abs(phase.value - 2))
      for (const lamp of headlights) lamp.emissiveIntensity = 0.32 + night * 7
      for (const lamp of rear) lamp.emissiveIntensity = 0.3 + night * 1.5 + brake.value * 7
    })
  } else {
    const isBus = kind === 'ctb-bus',
      bike = kind === 'scooter',
      isVan = kind === 'van'
    const shell = bike ? scooter() : (isBus ? bus : isVan ? van : hatch)(false, true)
    const { tone, finish } = shell.attributes,
      tint = new Color(color)
    for (let i = 0; i < tone.count; i++) if (finish.getW(i)) tone.setXYZ(i, tint.r, tint.g, tint.b)
    const mesh = new Mesh(shell, material)
    mesh.castShadow = mesh.receiveShadow = true
    body.add(mesh)
    if (isBus) body.add(new Mesh(busBoards(), lettering()))
    const [width, front, rear, r] = isBus
      ? [1.1, -3.5, 2.7, 0.5]
      : bike
        ? [0, -0.64, 0.64, 0.235]
        : isVan
          ? [0.77, -1.3, 1.35, 0.32]
          : [0.76, -1.18, 1.16, 0.29]
    const model = new Model()
    wheel(model, 0, 0, r, bike ? 0.14 : isBus ? 0.32 : 0.24)
    for (let k = 0; k < 6; k++)
      model.box([bike ? 0.13 : 0.21, 0.035, r * 1.1], [0, r, 0], { color: '#4c5459', metal: 0.8 }, [(k * Math.PI) / 6, 0, 0])
    const geometry = model.build().translate(0, -r, 0)
    for (const x of bike ? [0] : [-width, width])
      for (const z of [front, rear]) {
        const tire = new Mesh(geometry, material)
        tire.position.set(x, r, z)
        tire.castShadow = true
        root.add(tire)
        steer.push((travel, turn) => tire.rotation.set(-travel / r, z === front ? -turn : 0, 0, 'YXZ'))
      }
  }
  const strobes = kind === 'police' ? police(body) : []
  const driver = kind === 'scooter' ? rider() : null
  if (driver) body.add(driver)
  let travel = 0,
    last = 0
  return {
    root,
    rest() {
      travel = last = 0
      body.rotation.set(0, 0, 0)
    },
    pose(s: Driver, ground: Ground, dt: number, occupied = true, flashing = false) {
      const x = Math.sin(s.heading),
        z = -Math.cos(s.heading),
        d = spec.base / 2
      const height = (f: number) => ground.rise(s.x + f * x, s.z + f * z, s.y) + ground.height(s.x + f * x, s.z + f * z, s.y)
      const a = height(d),
        b = height(-d)
      root.position.set(s.x, (a + b) / 2, s.z)
      root.rotation.set(Math.atan2(a - b, spec.base), -s.heading, 0, 'YXZ')
      const ease = Math.min(1, dt * 8),
        clamp = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n))
      body.rotation.x += (clamp(((s.speed - last) / Math.max(dt, 0.01)) * 0.004, 0.09 / spec.base) - body.rotation.x) * ease
      body.rotation.z +=
        (clamp(((s.speed * s.speed * Math.tan(s.steer)) / spec.base) * (driver ? -0.039 : 0.01), driver ? 0.43 : 0.085) - body.rotation.z) * ease
      last = s.speed
      travel += dt * s.speed
      brake.value = s.braking ? 1 : 0
      for (const animate of steer) animate(travel, s.steer)
      strobes.forEach((lamp, i) => lamp(flashing && Math.floor(performance.now() / 125) % 2 === i))
      if (driver) driver.visible = occupied
    },
  }
}

/** Only nearby cars need articulated models. Recycle them across traffic slots and handovers. */
export class Vehicles {
  private readonly pool = new Map<string, ReturnType<typeof build>[]>()
  private readonly live = new Map<number, { key: string; mesh: ReturnType<typeof build> }>()
  private readonly seen = new Set<number>()
  constructor(
    private scene: Scene,
    private ground: Ground,
    private registry: AssetRegistry,
  ) {}
  private release(id: number) {
    const item = this.live.get(id)!
    this.scene.remove(item.mesh.root)
    this.pool.get(item.key)!.push(item.mesh)
    this.live.delete(id)
  }
  draw(id: number, car: Car, dt: number, occupied = true, flashing = false, passenger = false) {
    const key = car.kind + car.color + (occupied ? '' : '-empty') + (passenger ? '-fare' : '')
    this.seen.add(id)
    if (this.live.has(id) && this.live.get(id)!.key !== key) this.release(id)
    if (!this.live.has(id)) {
      if (!this.pool.has(key)) this.pool.set(key, [])
      const mesh = this.pool.get(key)!.pop() ?? build(car.kind, car.color, this.registry, occupied, passenger)
      this.live.set(id, { key, mesh })
      this.scene.add(mesh.root)
    }
    this.live.get(id)!.mesh.pose(car, this.ground, dt, occupied, flashing)
  }
  /** Forget how everybody was leaning and rolling, so that the same drive looks the same again. */
  rest() {
    for (const id of this.live.keys()) this.release(id)
    for (const mesh of [...this.pool.values()].flat()) mesh.rest()
  }
  finish() {
    for (const id of this.live.keys()) if (!this.seen.has(id)) this.release(id)
    this.seen.clear()
  }
}
