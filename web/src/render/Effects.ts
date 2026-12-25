/** Short-lived things: smoke, fire, sparks, dust, muzzle flashes, tracers and the rubber tyres leave behind. */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry,
  Quaternion, ShaderMaterial, Vector3, type Scene,
} from 'three'

const MOST = 420, TRACERS = 32, MARKS = 700
interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; grow: number; r: number; g: number; b: number; alpha: number; /** 1 shines, 0 covers what is behind it. */ glow: number; drag: number; pull: number }
const color = new Color(), matrix = new Matrix4(), from = new Vector3(), way = new Vector3(), forward = new Vector3(0, 0, 1), turn = new Quaternion(), size = new Vector3()
const spread = (n: number) => (Math.random() * 2 - 1) * n

export class Effects {
  private readonly puffs: Puff[] = []
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly where = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4)
  private readonly cloud: InstancedMesh
  private readonly streaks = new InstancedMesh(new BoxGeometry(0.03, 0.03, 1), new MeshBasicMaterial({ color: new Color('#ffd58a').multiplyScalar(3), transparent: true, opacity: 0.7, depthWrite: false }), TRACERS)
  private readonly shots: { from: Vector3; to: Vector3; age: number }[] = []
  private readonly rubber: Mesh<BufferGeometry>
  private readonly tracks = new Map<string, { x: number; z: number; ax: number; az: number; bx: number; bz: number; y: number }>()
  private next = 0

  constructor(scene: Scene) {
    const quad = new PlaneGeometry(1, 1)
    quad.setAttribute('tint', this.tint)
    quad.setAttribute('at', this.where)
    this.cloud = new InstancedMesh(quad, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 tint; attribute vec4 at; varying vec4 vTint; varying vec2 vAt; void main() { vTint = tint; vAt = uv * 2.0 - 1.0; vec4 p = modelViewMatrix * vec4(at.xyz, 1.0); p.xy += position.xy * at.w; gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec4 vTint; varying vec2 vAt; void main() { float d = 1.0 - smoothstep(0.1, 1.0, length(vAt)); float a = abs(vTint.a) * d; gl_FragColor = vec4(vTint.rgb * a, vTint.a < 0.0 ? 0.0 : a); }',
    }), MOST)
    this.tint.setUsage(DynamicDrawUsage)
    this.where.setUsage(DynamicDrawUsage)
    const marks = new BufferGeometry(), index: number[] = []
    for (let i = 0; i < MARKS; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2)
    marks.setAttribute('position', new BufferAttribute(new Float32Array(MARKS * 12), 3).setUsage(DynamicDrawUsage))
    marks.setIndex(index)
    this.rubber = new Mesh(marks, new MeshBasicMaterial({ color: '#0b0b0c', transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: 2 }))
    for (const mesh of [this.cloud, this.streaks, this.rubber]) {
      mesh.frustumCulled = false
      scene.add(mesh)
    }
    this.cloud.renderOrder = 5
  }

  private puff(x: number, y: number, z: number, hex: string, { vx = 0, vy = 0, vz = 0, life = 1, size = 0.5, grow = 0, alpha = 0.5, glow = 0, bright = 1, drag = 1.5, pull = 0 }) {
    if (this.puffs.length >= MOST) this.puffs.shift()
    color.set(hex).multiplyScalar(bright)
    this.puffs.push({ x, y, z, vx, vy, vz, age: 0, life, size, grow, r: color.r, g: color.g, b: color.b, alpha, glow, drag, pull })
  }
  sparks(x: number, y: number, z: number, many: number, vx = 0, vz = 0) {
    for (let i = 0; i < many; i++) this.puff(x, y, z, '#ffc46b', { vx: vx * 0.4 + spread(4), vy: 1 + Math.random() * 3.5, vz: vz * 0.4 + spread(4), life: 0.25 + Math.random() * 0.4, size: 0.07, alpha: 1, glow: 1, bright: 5, drag: 0.6, pull: 9.8 })
  }
  dust(x: number, y: number, z: number, many = 5, hex = '#b8a78d', scale = 1) {
    for (let i = 0; i < many; i++) this.puff(x + spread(0.15), y + 0.1, z + spread(0.15), hex, { vx: spread(1.1), vy: 0.5 + Math.random(), vz: spread(1.1), life: 0.5 + Math.random() * 0.5, size: 0.25 * scale, grow: 1.3 * scale, alpha: 0.35 })
  }
  smoke(x: number, y: number, z: number, black = false) {
    this.puff(x + spread(0.2), y, z + spread(0.2), black ? '#1b1a19' : '#a9adb0', { vx: spread(0.35) + 0.3, vy: 1.3 + Math.random() * 0.8, vz: spread(0.35), life: 1.6 + Math.random() * 1.2, size: 0.4, grow: 1.1, alpha: black ? 0.6 : 0.28, drag: 0.3 })
  }
  fire(x: number, y: number, z: number, scale = 1) {
    this.puff(x + spread(0.45 * scale), y, z + spread(0.45 * scale), Math.random() < 0.6 ? '#ff7a1a' : '#ffd04a', { vx: spread(0.3), vy: 1.6 + Math.random() * 1.6, vz: spread(0.3), life: 0.35 + Math.random() * 0.4, size: 0.6 * scale, grow: -0.6 * scale, alpha: 0.8, glow: 1, bright: 2.2, drag: 0.4 })
  }
  screech(x: number, y: number, z: number) {
    this.puff(x, y + 0.12, z, '#c9cdd0', { vx: spread(0.5), vy: 0.35, vz: spread(0.5), life: 0.7 + Math.random() * 0.5, size: 0.35, grow: 1.7, alpha: 0.17 })
  }
  flash(x: number, y: number, z: number, scale = 1) {
    this.puff(x, y, z, '#ffd98a', { life: 0.055, size: 0.42 * scale, alpha: 1, glow: 1, bright: 5 })
  }
  boom(x: number, y: number, z: number) {
    this.flash(x, y + 1, z, 20)
    for (let i = 0; i < 34; i++) this.puff(x + spread(0.8), y + 0.6, z + spread(0.8), i % 3 ? '#ff7a1a' : '#ffd977', { vx: spread(6.5), vy: 1 + Math.random() * 6, vz: spread(6.5), life: 0.45 + Math.random() * 0.65, size: 1.5, grow: 2.4, alpha: 0.9, glow: 1, bright: 2.6, drag: 2.6 })
    for (let i = 0; i < 26; i++) this.puff(x + spread(1), y + 1, z + spread(1), '#1c1a18', { vx: spread(3), vy: 2 + Math.random() * 4, vz: spread(3), life: 2 + Math.random() * 2, size: 1.4, grow: 1.8, alpha: 0.65, drag: 1.2 })
    this.sparks(x, y + 0.8, z, 40)
  }
  tracer(a: Vector3, b: Vector3) {
    if (this.shots.length < TRACERS) this.shots.push({ from: a.clone(), to: b.clone(), age: 0 })
  }

  /** Rubber under one wheel. Call it every frame while the wheel slides, and `lift` when it stops. */
  skid(id: string, x: number, y: number, z: number, heading: number) {
    const last = this.tracks.get(id), half = 0.09, ax = x + Math.cos(heading) * half, az = z + Math.sin(heading) * half, bx = x - Math.cos(heading) * half, bz = z - Math.sin(heading) * half
    const step = last ? Math.hypot(last.x - x, last.z - z) : 0
    if (last && step < 0.28) return
    this.tracks.set(id, { x, z, ax, az, bx, bz, y })
    if (!last || step > 3) return
    const at = this.rubber.geometry.attributes.position as BufferAttribute, i = this.next * 4
    at.setXYZ(i, last.ax, last.y + 0.03, last.az)
    at.setXYZ(i + 1, last.bx, last.y + 0.03, last.bz)
    at.setXYZ(i + 2, ax, y + 0.03, az)
    at.setXYZ(i + 3, bx, y + 0.03, bz)
    at.needsUpdate = true
    this.next = (this.next + 1) % MARKS
  }
  lift(id: string) { this.tracks.delete(id) }

  update(dt: number) {
    let n = 0
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i]
      if ((p.age += dt) >= p.life) { this.puffs.splice(i, 1); continue }
      const slow = Math.exp(-p.drag * dt)
      p.vx *= slow
      p.vz *= slow
      p.vy = p.vy * slow - p.pull * dt
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      p.size = Math.max(0.01, p.size + p.grow * dt)
    }
    for (const p of this.puffs) {
      const t = p.age / p.life, alpha = p.alpha * Math.min(1, (1 - t) * 1.6) * (p.glow ? 1 : Math.min(1, t * 8 + 0.3))
      this.where.setXYZW(n, p.x, p.y, p.z, p.size)
      this.tint.setXYZW(n++, p.r, p.g, p.b, p.glow ? -alpha : alpha)
    }
    this.cloud.count = n
    this.cloud.visible = n > 0
    this.where.needsUpdate = this.tint.needsUpdate = true
    this.streaks.count = 0
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i], far = s.from.distanceTo(s.to), at = s.age * 260
      if (at > far || far < 0.5) { this.shots.splice(i, 1); continue }
      s.age += dt
      way.subVectors(s.to, s.from).divideScalar(far)
      const long = Math.min(7, far - at)
      this.streaks.setMatrixAt(this.streaks.count++, matrix.compose(from.copy(s.from).addScaledVector(way, at + long / 2), turn.setFromUnitVectors(forward, way), size.set(1, 1, long)))
    }
    this.streaks.visible = this.streaks.count > 0
    this.streaks.instanceMatrix.needsUpdate = true
  }
  clear() {
    this.puffs.length = this.shots.length = 0
    this.tracks.clear()
    ;(this.rubber.geometry.attributes.position.array as Float32Array).fill(0)
    this.rubber.geometry.attributes.position.needsUpdate = true
  }
}
