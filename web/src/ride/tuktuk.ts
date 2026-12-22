import { BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshLambertMaterial, Shape, SphereGeometry, type BufferGeometry, type Material } from 'three'

const paint = new MeshLambertMaterial({ color: '#c8322a' })
const canvas = new MeshLambertMaterial({ color: '#33363b' })
const trim = new MeshLambertMaterial({ color: '#c9ccd0' })
const glass = new MeshLambertMaterial({ color: '#31424a', emissive: '#22343d' })
const seat = new MeshLambertMaterial({ color: '#4a3327' })
const lamp = new MeshLambertMaterial({ color: '#fff4d6', emissive: '#8a7f60' })
const tail = new MeshLambertMaterial({ color: '#d4281c', emissive: '#7a0f08' })
const WHEEL_RADIUS = 0.23

/** Side profile in (forward, up) metres, extruded across the body. */
function panel(points: [number, number][], width: number) {
  const shape = new Shape()
  points.forEach(([f, y], i) => (i ? shape.lineTo(f, y) : shape.moveTo(f, y)))
  const geometry = new ExtrudeGeometry(shape, { depth: width - 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 })
  return geometry.translate(0, 0, -(width - 0.06) / 2).rotateY(Math.PI / 2) // forward becomes -z
}

/** Low-poly Bajaj-style three-wheeler, nose towards -z, wheels on y = 0. */
export function createTukTuk() {
  const root = new Group(), body = new Group()
  const add = (geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    body.add(mesh)
    return mesh
  }
  add(panel([[-1.25, 0.3], [0.55, 0.26], [0.55, 0.42], [-0.35, 0.45], [-0.5, 0.86], [-1.3, 0.9]], 1.3), paint) // tub and rear quarters
  add(panel([[0.5, 0.26], [1.2, 0.42], [1.3, 0.66], [0.98, 1.02], [0.72, 1.04], [0.5, 0.5]], 0.86), paint) // nose
  add(panel([[-1.32, 0.88], [-1.24, 0.88], [-1.12, 1.6], [-0.6, 1.7], [0.3, 1.7], [0.6, 1.58], [0.56, 1.66], [0.28, 1.78], [-0.62, 1.78], [-1.2, 1.68]], 1.28), canvas) // hood
  add(new BoxGeometry(1.0, 0.56, 0.03), glass, 0, 1.31, -0.78).rotation.x = -0.32 // windscreen
  add(new BoxGeometry(0.7, 0.3, 0.03), glass, 0, 1.26, 1.27).rotation.x = 0.17 // rear window
  for (const side of [-1, 1]) {
    add(new BoxGeometry(0.05, 0.66, 0.05), canvas, side * 0.55, 1.32, -0.76).rotation.x = -0.32
    add(new BoxGeometry(0.05, 0.85, 0.05), canvas, side * 0.6, 1.28, 0.42)
    add(new BoxGeometry(0.14, 0.09, 0.03), tail, side * 0.5, 0.68, 1.33)
    add(new BoxGeometry(0.03, 0.05, 1.5), trim, side * 0.665, 0.5, 0.35)
  }
  add(new BoxGeometry(1.1, 0.16, 0.42), seat, 0, 0.62, 0.62)
  add(new BoxGeometry(1.1, 0.5, 0.1), seat, 0, 0.9, 0.88)
  add(new BoxGeometry(0.42, 0.14, 0.36), seat, 0, 0.66, -0.12)
  add(new BoxGeometry(0.46, 0.13, 0.02), trim, 0, 0.45, 1.34) // number plate
  add(new SphereGeometry(0.11, 12, 8), lamp, 0, 0.74, -1.24)

  const tyre = new CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.13, 18).rotateZ(Math.PI / 2)
  const hub = new CylinderGeometry(0.12, 0.12, 0.14, 10).rotateZ(Math.PI / 2)
  const wheel = (x: number, z: number) => {
    const pivot = new Group(), spin = new Group()
    spin.add(new Mesh(tyre, canvas), new Mesh(hub, trim))
    spin.children.forEach((c) => (c.castShadow = true))
    pivot.position.set(x, WHEEL_RADIUS, z)
    pivot.add(spin)
    root.add(pivot)
    return { pivot, spin }
  }
  const front = wheel(0, -0.98), rear = [wheel(-0.55, 0.82), wheel(0.55, 0.82)]
  root.add(body)

  return {
    root,
    pose(x: number, z: number, heading: number, speed: number, steer: number, dt: number) {
      root.position.set(x, 0, z)
      root.rotation.y = -heading
      front.pivot.rotation.y = -steer
      for (const { spin } of [front, ...rear]) spin.rotation.x -= (speed / WHEEL_RADIUS) * dt
      const roll = Math.max(-0.07, Math.min(0.07, speed * steer * 0.035))
      body.rotation.z += (roll - body.rotation.z) * Math.min(1, dt * 6)
    },
  }
}
