import { ACESFilmicToneMapping, HalfFloatType, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { mobile, type Lighting, type Quality } from './Lighting'

export const levels = ['High', 'Medium', 'Low'] as const
const caps = { High: 1.5, Medium: 1.25, Low: 0.9 }

/** Single HDR scene pass. Only highlights above the emissive threshold bleed into nearby pixels. */
export class Graphics {
  private readonly composer: EffectComposer
  private readonly bloom = new UnrealBloomPass(new Vector2(256, 256), 0.2, 0.38, 1.55)
  quality: Quality = mobile ? 'Medium' : 'High'
  ratio = 1
  fps = 0
  private elapsed = 0
  private frames = 0
  private slow = 0
  private frame = 0
  private skipped = false
  private pinned = false

  constructor(
    private renderer: WebGLRenderer,
    private scene: Scene,
    private camera: PerspectiveCamera,
    private light: Lighting,
  ) {
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.08
    this.composer = new EffectComposer(renderer, new WebGLRenderTarget(1, 1, { type: HalfFloatType }))
    this.composer.addPass(new RenderPass(scene, camera))
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.apply()
  }
  pick(quality: Quality) {
    this.quality = quality
    this.apply()
  }
  /** Hold High at one sharpness whatever the frame rate, and draw the mirror afresh for every frame. */
  pin(ratio: number) {
    this.quality = 'High'
    this.apply()
    this.pinned = true
    this.ratio = ratio
    this.resize()
  }
  private apply() {
    this.ratio = Math.min(devicePixelRatio, caps[this.quality])
    this.slow = 0
    this.skipped = false
    this.light.quality(this.quality)
    this.resize()
  }
  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement
    this.renderer.setPixelRatio(this.ratio)
    this.renderer.setSize(w, h, false)
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      const samples = this.quality === 'High' ? 2 : 0
      if (target.samples !== samples) {
        target.dispose()
        target.samples = samples
      }
    }
    this.composer.setSize(Math.round(w * this.ratio), Math.round(h * this.ratio))
    const scale = this.quality === 'High' ? 0.68 : 0.42
    this.bloom.setSize(Math.round(w * this.ratio * scale), Math.round(h * this.ratio * scale))
  }
  draw(dt: number, ready: boolean, reflect: () => void) {
    this.adapt(dt, ready) // first, as another size clears the picture
    const cheap = this.quality === 'Low' || this.skipped
    if (this.pinned || this.frame++ % (cheap ? 4 : this.quality === 'High' ? 2 : 3) === 0) reflect()
    if (cheap) this.renderer.render(this.scene, this.camera)
    else {
      this.bloom.threshold = 1.75 - this.light.night * 0.92
      this.composer.render(dt)
    }
  }
  /** Measure the frame rate, and draw fewer pixels if it stays low. */
  private adapt(dt: number, ready: boolean) {
    if (document.hidden || !ready || this.pinned) {
      this.elapsed = this.frames = 0
      return
    }
    this.frames++
    if ((this.elapsed += dt) < 1.25) return
    this.fps = Math.round((this.frames / this.elapsed) * 10) / 10
    this.elapsed = this.frames = 0
    this.slow = this.fps < (mobile ? 34 : 49) ? this.slow + 1 : 0
    if (this.slow < 2) return
    this.slow = 0
    const floor = mobile ? 0.72 : 0.75
    if (this.ratio > floor) {
      this.ratio = Math.max(floor, this.ratio - 0.2)
      this.resize()
    } else this.skipped = true
  }
}
