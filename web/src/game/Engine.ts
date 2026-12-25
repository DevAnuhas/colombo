import index from '../sounds/index.json'
import { handling, type Kind } from './Handling'

/**
 * How each vehicle sounds. `low` and `high` are how often its engine fires in a second, idling and flat out. Without
 * `gears` a belt drives it: a scooter's engine jumps to its working speed and stays about there.
 */
const engines: Record<Kind, { bank: keyof typeof index.engines; low: number; high: number; gears: number; loud: number; dull?: number }> = {
  tuktuk: { bank: 'tuktuk', low: 14, high: 45, gears: 4, loud: 0.8 },
  hatch: { bank: 'car', low: 24, high: 200, gears: 5, loud: 0.6 },
  sedan: { bank: 'car', low: 22, high: 178, gears: 5, loud: 0.5, dull: 0.6 },
  van: { bank: 'car', low: 23, high: 160, gears: 4, loud: 0.65, dull: 0.8 },
  'ctb-bus': { bank: 'bus', low: 29, high: 122, gears: 5, loud: 1 },
  scooter: { bank: 'bike', low: 11, high: 60, gears: 0, loud: 0.6 },
  police: { bank: 'bike', low: 9.5, high: 52, gears: 5, loud: 0.8 },
}

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n))
export const glide = (p: AudioParam, to: number, now: number, over = 0.04) => p.setTargetAtTime(to, now, over)

/** One running engine: a ring of tape for every speed it was recorded at, of which the two nearest are heard. */
export class Engine {
  private readonly layers: { hz: number; side: 'on' | 'off'; level: number; source: AudioBufferSourceNode; gain: GainNode }[] = []
  private readonly tone: BiquadFilterNode
  private readonly gain: GainNode
  private readonly pan: StereoPannerNode
  private gear = 0
  private revs = 0
  private load = 0
  /** Until when the clutch is down for a change of gear. */
  private shift = 0
  constructor(private readonly ctx: AudioContext | OfflineAudioContext, out: AudioNode, readonly kind: Kind, buffer: (name: string) => AudioBuffer | undefined, both: boolean) {
    this.tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1200, Q: 0.3 })
    this.gain = new GainNode(ctx, { gain: 0 })
    this.pan = new StereoPannerNode(ctx)
    this.tone.connect(this.gain).connect(this.pan).connect(out)
    const bank: { on: Ring[]; off?: Ring[] } = index.engines[engines[kind].bank]
    for (const side of both ? (['on', 'off'] as const) : (['on'] as const))
      for (const { name, hz, seconds } of bank[side] ?? []) {
        const tape = buffer(name)
        if (!tape) continue
        const source = new AudioBufferSourceNode(ctx, { buffer: tape, loop: true, loopStart: index.edge, loopEnd: index.edge + seconds }), gain = new GainNode(ctx, { gain: 0 })
        source.connect(gain).connect(this.tone)
        source.start(0, index.edge + Math.random() * seconds)
        this.layers.push({ hz, side, level: 0, source, gain })
      }
  }
  /** `pedal` from 0 to 1, `far` in metres from whoever listens. */
  run(dt: number, speed: number, pedal: number, volume = 1, pan = 0, far = 0) {
    const { low, high, gears, loud, dull = 1 } = engines[this.kind], now = this.ctx.currentTime, pace = Math.abs(speed), top = handling[this.kind].max * 1.06
    let want: number
    if (gears) {
      const reach = (gear: number) => top * ((gear + 1) / gears) ** 1.15
      if (pace > reach(this.gear) * 0.94 && this.gear < gears - 1) {
        this.gear++
        this.shift = now + 0.17
      } else if (this.gear && pace < reach(this.gear - 1) * 0.6) this.gear--
      want = Math.max(pace / reach(this.gear), pedal * 0.3) // the clutch slips when it sets off
    } else want = pedal > 0.05 ? 0.55 + (0.45 * pace) / top : (0.6 * pace) / top
    this.revs += (clamp(want) - this.revs) * (1 - Math.exp(-dt * (want > this.revs ? 7 : 4.5)))
    this.load += ((now < this.shift ? 0 : clamp(pedal)) - this.load) * (1 - Math.exp(-dt * 14))

    const hz = low + (high - low) * this.revs
    for (const side of ['on', 'off'] as const) {
      const mine = this.layers.filter((l) => l.side === side), other = this.layers.some((l) => l.side !== side)
      const share = !other ? 1 : Math.sqrt(side === 'on' ? this.load : 1 - this.load)
      const above = mine.findIndex((l) => l.hz >= hz), b = above < 0 ? mine.length - 1 : above, a = above < 0 ? b : Math.max(0, b - 1)
      const mix = a === b ? 0 : (hz - mine[a].hz) / (mine[b].hz - mine[a].hz)
      mine.forEach((l, i) => {
        const level = share * (i === a ? Math.cos((mix * Math.PI) / 2) : i === b ? Math.sin((mix * Math.PI) / 2) : 0)
        if (level < 0.001 && !l.level) return
        l.level = level < 0.001 ? 0 : level
        glide(l.gain.gain, l.level, now, 0.03)
        glide(l.source.playbackRate, clamp(hz / l.hz, 0.4, 2.2), now, 0.03)
      })
    }
    // Under load an engine barks; air and distance swallow the top.
    glide(this.tone.frequency, ((1100 + 7000 * this.load + 2500 * this.revs) * dull) / (1 + far / 22), now)
    glide(this.gain.gain, volume * loud * (0.42 + 0.28 * this.revs + 0.3 * this.load), now, 0.05)
    glide(this.pan.pan, pan, now)
  }
  stop() {
    const now = this.ctx.currentTime
    glide(this.gain.gain, 0, now, 0.06)
    for (const l of this.layers) l.source.stop(now + 0.4)
    setTimeout(() => this.pan.disconnect(), 500)
  }
}
interface Ring { name: string; hz: number; seconds: number }
