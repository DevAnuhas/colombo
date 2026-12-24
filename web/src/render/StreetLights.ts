import {
  AdditiveBlending,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SpotLight,
  type Scene,
} from 'three'
import { handling, type Car, type Ground } from '../game/Handling'
import { along, distance, type Point } from '../game/Roads'
import { TURN, type SceneData } from '../street/scene'
import type { Garage } from './models'

const beacon = [new Color('#2860ff'), new Color('#0b1c55')]
const matrix = new Matrix4(),
  amber = new Color('#ffb268'),
  white = new Color('#ffe7bf'),
  red = new Color('#ff1c09')
function glow(billboard: boolean) {
  const material = new ShaderMaterial({
    uniforms: { power: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: `
      varying vec2 vAt;
      varying vec3 tint;
      void main() {
        vAt = uv*2.0-1.0;
        tint = instanceColor;
        vec4 p = modelViewMatrix * instanceMatrix * vec4(${billboard ? '0.0,0.0,0.0' : 'position'},1.0);
        ${billboard ? '// Half a metre nearer, or the nose of a car cuts into the glow of its own lamps.\n        p.xyz *= 1.0 - min(0.5, 0.5 / length(p.xyz));\n        p.xy += position.xy * length(instanceMatrix[0].xyz);' : ''}
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec2 vAt;
      varying vec3 tint;
      uniform float power;
      void main() {
        float r2 = dot(vAt,vAt);
        gl_FragColor = vec4(tint * power * ${billboard ? '(0.48*exp(-5.0*r2)+3.0*exp(-100.0*r2))' : '0.135*max(0.0,exp(-3.5*r2)-0.033)'},1.0);
      }`,
  })
  const plane = new PlaneGeometry(2, 2)
  if (!billboard) plane.rotateX(-Math.PI / 2)
  const mesh = new InstancedMesh(plane, material, 320)
  mesh.frustumCulled = false
  mesh.setColorAt(0, white)
  return mesh
}

export class StreetLights {
  private readonly marker = new Group()
  private readonly jewel = new Mesh(new OctahedronGeometry(0.55), new MeshBasicMaterial())
  private readonly halos = glow(true)
  private readonly pools = glow(false)
  private readonly beam = new SpotLight('#ffefd2', 0, 36, 0.46, 0.68, 1.5)
  private readonly lamps
  constructor(
    scene: Scene,
    { lamps }: SceneData,
    private ground: Ground,
    private garage: Garage,
  ) {
    this.lamps = Array.from({ length: lamps.length / 4 }, (_, i) => {
      const [x, z, t, rise] = lamps.slice(i * 4, i * 4 + 4)
      return { ...along({ x: x / 10, z: z / 10 }, t * TURN, 2.22), y: rise / 100 }
    })
    const ring = new Mesh(new RingGeometry(2.2, 2.36, 48), this.jewel.material)
    ring.rotation.x = -Math.PI / 2
    this.marker.add(ring, this.jewel)
    scene.add(this.marker, this.pools, this.halos, this.beam, this.beam.target)
  }
  update(
    time: number,
    night: number,
    p: Point,
    car: Car | null,
    traffic: (Point & Pick<Car, 'y' | 'heading' | 'kind'>)[],
    patrols: Car[],
    target: Point | undefined,
    race: boolean,
  ) {
    this.marker.visible = !!target
    if (target) {
      this.marker.position.set(target.x, this.ground.rise(target.x, target.z, 0) + 0.14, target.z)
      this.jewel.position.y = 2.9 + 0.18 * Math.sin(time * 4)
      this.jewel.rotation.y = time * 1.7
      this.jewel.scale.setScalar(Math.min(9, 1 + distance(p, target) / 75))
      this.jewel.material.color.set(race ? '#ffb62a' : '#48ffce').multiplyScalar(3)
      this.jewel.position.y += this.jewel.scale.x * 0.68
    }
    this.beam.intensity = car ? night * 385 : 0
    if (car) {
      const spec = handling[car.kind],
        d = spec.span + spec.radius
      const lamp = along(car, car.heading, d),
        to = along(car, car.heading, d + 13)
      this.beam.position.set(lamp.x, this.ground.rise(lamp.x, lamp.z, car.y) + 0.96, lamp.z)
      this.beam.target.position.set(to.x, this.ground.rise(to.x, to.z, (car.y ?? 0) + 0.5), to.z)
    }
    const { pools, halos } = this
    pools.count = halos.count = 0
    const put = (mesh: typeof pools, at: Point, height: number, w: number, l: number, color: Color, h = 0) => {
      if (mesh.count >= 320) return
      matrix.makeScale(w, 1, l).premultiply(rotation.makeRotationY(-h)).setPosition(at.x, height, at.z)
      mesh.setMatrixAt(mesh.count, matrix)
      mesh.setColorAt(mesh.count++, color)
    }
    if (night > 0.01) {
      for (const l of this.lamps)
        if (distance(l, p) < 210) {
          put(halos, l, l.y + 8.91, 1.9, 1.9, amber)
          put(pools, l, l.y + 0.16, 9, 9, amber)
        }
      for (const other of [...traffic, ...patrols])
        if (distance(other, p) < 110) {
          const at = this.garage[other.kind].lamp
          const front = along(other, other.heading, 4.7 - at.z)
          put(pools, front, this.ground.rise(front.x, front.z, other.y) + 0.05, 3.7, 7, white, other.heading)
          for (const side of at.x < 0.1 ? [0] : [-at.x, at.x]) {
            const lamp = along(other, other.heading, 0.04 - at.z, side)
            put(halos, lamp, this.ground.rise(lamp.x, lamp.z, other.y) + this.ground.height(other.x, other.z, other.y) + at.y, 0.72, 1, white)
          }
        }
      const flash = beacon[Math.floor(performance.now() / 125) % 2]
      for (const patrol of patrols)
        if (distance(patrol, p) < 100) {
          put(pools, patrol, this.ground.rise(patrol.x, patrol.z, patrol.y) + 0.06, 4.8, 5.5, flash, patrol.heading)
        }
      if (car) {
        const spec = handling[car.kind],
          tail = along(car, car.heading, -spec.span - spec.radius - 0.45)
        put(pools, tail, this.ground.rise(tail.x, tail.z, car.y) + 0.04, 1.9, car.braking ? 2.1 : 1.15, red, car.heading)
      }
    }
    for (const mesh of [pools, halos]) {
      mesh.visible = mesh.count > 0
      mesh.material.uniforms.power.value = night
      mesh.instanceMatrix.needsUpdate = true
      mesh.instanceColor!.needsUpdate = true
    }
  }
}
const rotation = new Matrix4()
