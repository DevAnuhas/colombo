import { Vector3, type PerspectiveCamera } from 'three'
import type { Collision } from '../ride/Collision'
import type { Ground } from '../ride/tuktuk'
import { angle } from './Roads'
import type { Sandbox } from './Sandbox'

export class Chase {
  yaw = 0
  private pitch = 0
  private orbit = 0
  private reach = 1
  private readonly target = new Vector3()
  private pointer?: number
  constructor(
    canvas: HTMLCanvasElement,
    private camera: PerspectiveCamera,
    private collision: Collision,
    private ground: Ground,
  ) {
    let x = 0,
      y = 0
    canvas.addEventListener('pointerdown', (e) => {
      if (this.pointer !== undefined) return
      this.pointer = e.pointerId
      canvas.setPointerCapture(e.pointerId)
      x = e.clientX
      y = e.clientY
    })
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointer) return
      this.yaw -= (e.clientX - x) * 0.006
      this.pitch = Math.max(-0.21, Math.min(0.8, this.pitch + (e.clientY - y) * 0.004))
      x = e.clientX
      y = e.clientY
      this.orbit = 1.7
    })
    canvas.addEventListener('lostpointercapture', () => {
      this.pointer = undefined
    })
  }
  reset(h: number) {
    this.yaw = h
    this.reach = 1
    this.pitch = this.orbit = 0
  }
  update(dt: number, game: Sandbox) {
    const { camera, target, ground } = this,
      p = game.player,
      foot = !game.kind,
      bus = game.kind === 'ctb-bus'
    if ((this.orbit -= dt) < 0 && this.pointer === undefined && !foot) {
      this.yaw += angle(p.heading, this.yaw) * Math.min(1, dt * 4)
      this.pitch *= Math.exp(-dt * 3)
    }
    const h = this.yaw,
      portrait = camera.aspect < 1
    const distance = (foot ? 4.1 : bus ? 12.8 : 6.65) * (portrait ? 1.36 : 1) + Math.abs(p.speed) * 0.11
    const bx = -Math.sin(h) * distance * Math.cos(this.pitch),
      bz = Math.cos(h) * distance * Math.cos(this.pitch)
    const free = Math.max(0.18, this.collision.clear(p.x, p.z, p.x + bx, p.z + bz) - 0.06)
    this.reach = free < this.reach ? free : this.reach + (free - this.reach) * Math.min(1, dt * 3)
    const base = ground.rise(p.x, p.z) + game.air * 0.44
    const lift = (foot ? 1.98 : bus ? 4.75 : 2.72) + (1 - this.reach) * 1.6 + Math.sin(this.pitch) * distance
    camera.position.set(p.x + bx * this.reach, base + Math.max(0.48, lift), p.z + bz * this.reach)
    const lead = foot ? 2.3 : 5
    target.set(p.x + Math.sin(h) * lead, 0, p.z - Math.cos(h) * lead)
    camera.lookAt(target.setY((foot ? 1.24 : bus ? 2.55 : 1.78) + (base + ground.rise(target.x, target.z)) / 2 - this.pitch * lead))
  }
}
