import index from '../sounds/index.json'
import { Engine, glide } from './Engine'
import { hasDoors, type Kind } from './Handling'

type Take = keyof typeof index.takes
type Tune = 'click' | 'swing' | 'cash' | 'pass' | 'fail' | 'tick' | 'go'
export type Noise = Take | Tune
interface Spot { x: number; z: number }
interface Running extends Spot { id: number; kind: Kind; speed: number }
export interface Scene {
  car: { kind: Kind; speed: number; sliding?: boolean } | null
  throttle: number
  /** Whose horn is heard, and where, unless it is the player's own. */
  horn: { kind: Kind; at?: Spot } | null
  /** How close the nearest siren is, 0 to 1. */
  siren: number
  coastal: boolean
  /** Where the camera is and which way it looks. */
  ear: Spot & { heading: number }
  others: readonly Running[]
}

const files = import.meta.glob<string>('../sounds/*.mp3', { query: '?url', import: 'default', eager: true })
const AROUND = 8, HEARD = 75 // other engines, and metres
/** How loud each take is, how much one may differ from the next, and at how many metres it is half as loud. */
const mixed: Record<Take, [volume: number, vary: number, reach?: number]> = {
  crash: [0.95, 0.12, 16], bump: [0.6, 0.15, 14], glass: [0.4, 0.1, 14], shot: [1, 0.05, 28], reload: [0.4, 0.02], boom: [1.4, 0.08, 45], door: [0.5, 0.06], open: [0.35, 0.06],
  punch: [0.7, 0.12], step: [0.13, 0.12], man: [0.65, 0.07], woman: [0.55, 0.06], gasp: [0.4, 0.06], hurt: [0.55, 0.08],
}
const voices: Take[] = ['man', 'woman', 'gasp']

/** Everything there is to hear. Works on an offline context too, which is how tester/sound.mjs listens to it. */
export class Mixer {
  private readonly out: GainNode
  private readonly tapes = new Map<string, AudioBuffer>()
  private readonly rings: Record<string, { gain: GainNode; source: AudioBufferSourceNode }> = {}
  private readonly noise: AudioBuffer
  private readonly wind: GainNode
  /** Every engine is here. One built any sooner would miss some of its tapes for good. */
  private ready = false
  private mine?: Engine
  private readonly around = new Map<number, Engine>()
  private readonly last: Partial<Record<Take, number>> = {}
  private cries: number[] = []
  private ear: Scene['ear'] = { x: 0, z: 0, heading: 0 }
  constructor(private readonly ctx: AudioContext | OfflineAudioContext) {
    this.out = new GainNode(ctx, { gain: 0 })
    this.out.connect(new DynamicsCompressorNode(ctx, { threshold: -14, ratio: 5, attack: 0.004, release: 0.18 })).connect(ctx.destination)
    this.noise = new AudioBuffer({ length: ctx.sampleRate * 2, sampleRate: ctx.sampleRate })
    const samples = this.noise.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
    this.wind = new GainNode(ctx, { gain: 0 })
    const source = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true })
    source.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 480, Q: 0.6 })).connect(this.wind).connect(this.out)
    source.start()
  }
  /** Engines first, so that driving off is never silent for long. */
  async load() {
    const fetched = (names: string[]) => {
      const next = async () => {
        for (let path; (path = names.shift()); ) {
          const tape = await fetch(files[path]).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b))
          this.tapes.set(path.slice(path.lastIndexOf('/') + 1, -4), tape)
        }
      }
      return Promise.all(Array.from({ length: 8 }, next))
    }
    const names = Object.keys(files), engine = (name: string) => /-(on|off)-/.test(name)
    await fetched(names.filter(engine))
    this.ready = true
    await fetched(names.filter((name) => !engine(name)))
    for (const [name, seconds] of Object.entries(index.rings)) {
      const source = new AudioBufferSourceNode(this.ctx, { buffer: this.tapes.get(name), loop: true, loopStart: index.edge, loopEnd: index.edge + seconds }), gain = new GainNode(this.ctx, { gain: 0 })
      source.connect(gain).connect(this.out)
      source.start(0, index.edge)
      this.rings[name] = { gain, source }
    }
  }
  private ring(name: keyof typeof index.rings, volume: number, over = 0.06, rate = 1) {
    const ring = this.rings[name]
    if (!ring) return
    glide(ring.gain.gain, volume, this.ctx.currentTime, over)
    glide(ring.source.playbackRate, rate, this.ctx.currentTime)
  }
  private engine(kind: Kind, both: boolean) {
    return new Engine(this.ctx, this.out, kind, (name) => this.tapes.get(name), both)
  }
  /** How something over there sounds from here. */
  private hear(at: Spot, reach = 9) {
    const dx = at.x - this.ear.x, dz = at.z - this.ear.z, far = Math.hypot(dx, dz), side = dx * Math.cos(this.ear.heading) + dz * Math.sin(this.ear.heading)
    return { far, volume: 1 / (1 + (far / reach) ** 1.7), pan: (0.85 * side) / Math.max(5, far) }
  }

  update(dt: number, scene: Scene, volume: number) {
    const { car, throttle, horn, siren, coastal, others } = scene, now = this.ctx.currentTime, pace = car ? Math.abs(car.speed) : 0
    this.ear = scene.ear
    glide(this.out.gain, volume, now, 0.05)
    if (this.mine && this.mine.kind !== car?.kind) {
      this.mine.stop()
      this.mine = undefined
    }
    if (car && this.ready) (this.mine ??= this.engine(car.kind, true)).run(dt, car.speed, Math.abs(throttle))

    // Whoever is heard already goes first, or two cars at the edge would keep swapping places.
    const rank = (o: { c: Running; far: number }) => (this.around.has(o.c.id) ? o.far * 0.8 : o.far)
    const near = this.ready ? others.map((c) => ({ c, ...this.hear(c) })).filter((o) => o.far < HEARD).sort((a, b) => rank(a) - rank(b)).slice(0, AROUND) : []
    for (const [id, engine] of this.around)
      if (!near.some((o) => o.c.id === id && o.c.kind === engine.kind)) {
        engine.stop()
        this.around.delete(id)
      }
    for (const { c, far, volume, pan } of near) {
      let engine = this.around.get(c.id)
      if (!engine) this.around.set(c.id, (engine = this.engine(c.kind, false)))
      engine.run(dt, c.speed, c.speed > 1 ? 0.45 : 0, volume * 0.75, pan, far)
    }

    const toot = !horn ? '' : horn.kind === 'ctb-bus' ? 'horn-bus' : hasDoors(horn.kind) ? 'horn-car' : 'horn-tuktuk'
    for (const name of ['horn-bus', 'horn-car', 'horn-tuktuk'] as const) this.ring(name, name === toot ? 0.5 * (horn!.at ? this.hear(horn!.at, 14).volume : 1) : 0, 0.012)
    this.ring('skid', car?.sliding && pace > 3 ? Math.min(0.5, 0.2 + pace * 0.02) : 0, 0.06, 0.85 + Math.min(0.3, pace * 0.012))
    this.ring('siren', siren * siren * 0.4)
    this.ring('coast', coastal ? 0.55 : 0, 1.2)
    this.ring('street', coastal ? 0.16 : 0.4, 1.2)
    glide(this.wind.gain, Math.min(0.12, pace * pace * 0.00014), now)
  }
  hush() { glide(this.out.gain, 0, this.ctx.currentTime, 0.05) }

  /** One take of a recording. Never the same one twice in a row, and never at quite the same pitch. */
  private take(name: Take, volume: number, at?: Spot, delay = 0) {
    const [loud, vary, reach] = mixed[name], count = index.takes[name], now = this.ctx.currentTime
    if (voices.includes(name)) {
      // A crowd that screams in step sounds like one person with an echo.
      this.cries = this.cries.filter((t) => t > now - 1.6)
      if (this.cries.length >= 4) return
      delay += this.cries.length * 0.13 + Math.random() * 0.12
      this.cries.push(now)
    }
    let n = Math.floor(Math.random() * count)
    if (count > 1 && n === this.last[name]) n = (n + 1) % count
    this.last[name] = n
    const buffer = this.tapes.get(`${name}-${n}`)
    if (!buffer) return
    // An MP3 starts with a moment of silence that some browsers keep.
    const first = buffer.getChannelData(0).findIndex((v) => Math.abs(v) > 0.015) / buffer.sampleRate
    const heard = at && this.hear(at, reach), source = new AudioBufferSourceNode(this.ctx, { buffer, playbackRate: 1 + (Math.random() * 2 - 1) * vary })
    source
      .connect(new BiquadFilterNode(this.ctx, { type: 'lowpass', frequency: 17000 / (1 + (heard?.far ?? 0) / 14), Q: 0.3 }))
      .connect(new GainNode(this.ctx, { gain: loud * volume * (heard?.volume ?? 1) }))
      .connect(new StereoPannerNode(this.ctx, { pan: heard?.pan ?? 0 }))
      .connect(this.out)
    source.start(now + delay, Math.max(0, first - 0.002))
  }
  /** `at` is where it happens; without it, it is the player's own. */
  play(noise: Noise, volume = 1, at?: Spot, delay = 0) {
    if (noise === 'crash') {
      // Steel first, then the body, then what falls off.
      this.take('bump', Math.min(1, 0.4 + volume), at)
      if (volume > 0.4) this.take('crash', volume, at)
      if (volume > 0.65) this.take('glass', volume, at, 0.05)
    } else if (noise in mixed) this.take(noise as Take, volume, at, delay)
    else this.tunes[noise as Tune](volume)
  }

  private burst(volume: number, seconds: number, from: number, to: number) {
    const t = this.ctx.currentTime, shape = new BiquadFilterNode(this.ctx, { type: 'bandpass' }), gain = new GainNode(this.ctx), source = new AudioBufferSourceNode(this.ctx, { buffer: this.noise })
    shape.frequency.setValueAtTime(from, t)
    shape.frequency.exponentialRampToValueAtTime(to, t + seconds)
    gain.gain.setValueAtTime(volume, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    source.connect(shape).connect(gain).connect(this.out)
    source.start(t, Math.random(), seconds)
  }
  private note(type: OscillatorType, volume: number, hz: number, seconds: number, delay = 0) {
    const t = this.ctx.currentTime + delay, osc = new OscillatorNode(this.ctx, { type, frequency: hz }), gain = new GainNode(this.ctx, { gain: 0.0001 })
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    osc.connect(gain).connect(this.out)
    osc.start(t)
    osc.stop(t + seconds + 0.02)
  }
  /** What the game itself says, as opposed to the city: these are meant to be tones. */
  private readonly tunes: Record<Tune, (v: number) => void> = {
    click: (v) => this.note('square', 0.08 * v, 1500, 0.03),
    swing: (v) => this.burst(0.3 * v, 0.16, 500, 1400),
    cash: (v) => { this.note('triangle', 0.24 * v, 1320, 0.09); this.note('triangle', 0.28 * v, 1760, 0.22, 0.08) },
    pass: (v) => [523, 659, 784, 1047].forEach((hz, i) => { this.note('triangle', 0.3 * v, hz, 0.75, i * 0.13); this.note('sine', 0.2 * v, hz / 2, 0.9, i * 0.13) }),
    fail: (v) => [392, 330, 262].forEach((hz, i) => this.note('sawtooth', 0.12 * v, hz, 0.7, i * 0.2)),
    tick: (v) => this.note('square', 0.12 * v, 660, 0.14),
    go: (v) => this.note('square', 0.15 * v, 1320, 0.45),
  }
}

/** Browsers stay silent until the first click or key, so nothing is even downloaded before that. */
export class Sound {
  muted = false
  volume = 0.8
  private ctx?: AudioContext
  private mixer?: Mixer
  private then = 0
  constructor() {
    const start = () => {
      if (!window.AudioContext) return
      if (!this.ctx) {
        this.ctx = new AudioContext()
        this.mixer = new Mixer(this.ctx)
        this.mixer.load().catch((e) => console.warn('No sound', e))
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume()
    }
    addEventListener('pointerdown', start)
    addEventListener('keydown', start)
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend()
      else if (this.ctx) start()
    })
  }
  update(scene: Scene) {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.mixer!.update(Math.min(0.1, now - this.then), scene, this.muted ? 0 : this.volume)
    this.then = now
  }
  /** Quiet while the game waits. */
  hush() { this.mixer?.hush() }
  play(noise: Noise, volume = 1, at?: Spot, delay = 0) {
    if (!this.muted && volume > 0.02) this.mixer?.play(noise, Math.min(1.4, volume), at, delay)
  }
}
