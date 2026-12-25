import { handling } from './Handling'
import type { Motor } from './Motors'

export type Noise = 'shot' | 'far shot' | 'click' | 'reload' | 'punch' | 'swing' | 'crash' | 'boom' | 'cash' | 'pass' | 'fail' | 'tick' | 'go' | 'step' | 'door' | 'hurt'
interface Scene { car: Motor | null; throttle: number; honk: boolean; /** How close the nearest siren is, 0 to 1. */ siren: number; coastal: boolean; muted: boolean; volume: number }

/** All sources run through one user-gesture-unlocked graph. Gains ramp to avoid clicks. */
function synth(ctx: AudioContext) {
  const output = ctx.createGain(), limit = ctx.createDynamicsCompressor()
  output.gain.value = 0
  output.connect(limit).connect(ctx.destination)
  const tone = (type: OscillatorType, frequency: number, cutoff?: number) => {
    const osc = ctx.createOscillator(),
      level = ctx.createGain()
    osc.frequency.value = frequency
    osc.type = type
    level.gain.value = 0
    let filter: BiquadFilterNode | undefined
    if (cutoff) {
      filter = ctx.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = cutoff
      osc.connect(filter).connect(level)
    } else osc.connect(level)
    level.connect(output)
    osc.start()
    return { hz: osc.frequency, volume: level.gain, cutoff: filter?.frequency }
  }
  const motor = tone('sawtooth', 46, 300), exhaust = tone('square', 23, 180), whine = tone('triangle', 92),
    horn = [tone('square', 394, 2400), tone('sawtooth', 496, 2400)],
    siren = tone('triangle', 690)
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const hiss = (type: BiquadFilterType, hz: number, q = 1) => {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.loop = true
    source.buffer = noise
    filter.type = type
    filter.frequency.value = hz
    filter.Q.value = q
    gain.gain.value = 0
    source.connect(filter).connect(gain).connect(output)
    source.start()
    return { hz: filter.frequency, volume: gain.gain }
  }
  const surf = hiss('lowpass', 340), tyres = hiss('bandpass', 1150, 5), wind = hiss('bandpass', 500, 0.6)

  /** One burst of noise or of a tone that dies away. */
  const burst = (volume: number, seconds: number, filter: BiquadFilterType, from: number, to: number, delay = 0) => {
    const t = ctx.currentTime + delay, source = ctx.createBufferSource(), shape = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = noise
    shape.type = filter
    shape.frequency.setValueAtTime(from, t)
    shape.frequency.exponentialRampToValueAtTime(to, t + seconds)
    gain.gain.setValueAtTime(volume, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    source.connect(shape).connect(gain).connect(output)
    source.start(t, Math.random() * 2, seconds)
  }
  const note = (type: OscillatorType, volume: number, from: number, to: number, seconds: number, delay = 0) => {
    const t = ctx.currentTime + delay, osc = ctx.createOscillator(), gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(to, t + seconds)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.001, t + seconds)
    osc.connect(gain).connect(output)
    osc.start(t)
    osc.stop(t + seconds + 0.02)
  }
  const noises: Record<Noise, (v: number) => void> = {
    shot: (v) => { burst(1.1 * v, 0.32, 'lowpass', 7000, 260); note('sine', 0.9 * v, 190, 42, 0.16); burst(0.18 * v, 0.9, 'lowpass', 900, 120, 0.05) },
    'far shot': (v) => { burst(0.5 * v, 0.4, 'lowpass', 1800, 160) },
    click: (v) => note('square', 0.08 * v, 1900, 900, 0.03),
    reload: (v) => { burst(0.18 * v, 0.05, 'bandpass', 2600, 1900); burst(0.24 * v, 0.06, 'bandpass', 1700, 2300, 0.75); burst(0.2 * v, 0.05, 'bandpass', 3200, 2200, 1.05) },
    punch: (v) => { burst(0.55 * v, 0.1, 'lowpass', 900, 110); note('sine', 0.6 * v, 130, 50, 0.1) },
    swing: (v) => burst(0.1 * v, 0.16, 'bandpass', 500, 1400),
    crash: (v) => { burst(0.95 * v, 0.42, 'lowpass', 3400, 130); note('sine', 0.7 * v, 95, 34, 0.24); burst(0.3 * v, 0.5, 'highpass', 3200, 5200, 0.03) },
    boom: (v) => { burst(1.6 * v, 1.7, 'lowpass', 1500, 40); note('sine', 1.4 * v, 85, 22, 1.1) },
    cash: (v) => { note('triangle', 0.24 * v, 1320, 1320, 0.09); note('triangle', 0.28 * v, 1760, 1760, 0.22, 0.08) },
    pass: (v) => [523, 659, 784, 1047].forEach((hz, i) => { note('triangle', 0.3 * v, hz, hz, 0.75, i * 0.13); note('sine', 0.2 * v, hz / 2, hz / 2, 0.9, i * 0.13) }),
    fail: (v) => [392, 330, 262].forEach((hz, i) => note('sawtooth', 0.12 * v, hz, hz * 0.97, 0.7, i * 0.2)),
    tick: (v) => note('square', 0.12 * v, 660, 660, 0.14),
    go: (v) => note('square', 0.15 * v, 1320, 1320, 0.45),
    step: (v) => burst(0.05 * v, 0.06, 'lowpass', 700, 200),
    door: (v) => { burst(0.35 * v, 0.09, 'lowpass', 700, 130); note('sine', 0.3 * v, 105, 60, 0.09) },
    hurt: (v) => burst(0.32 * v, 0.14, 'lowpass', 600, 90),
  }

  let revs = 0
  return {
    noises,
    update({ car, throttle, honk, siren: near, coastal, muted, volume }: Scene) {
      const now = ctx.currentTime,
        ramp = (p: AudioParam, n: number, over = 0.045) => p.setTargetAtTime(n, now, over)
      const pace = car ? Math.abs(car.speed) : 0, share = car ? pace / handling[car.kind].max : 0
      // Five gears: the revs climb and drop back, and rise when the driver asks for more.
      const gear = Math.min(4, Math.floor(share * 5.2)), within = Math.min(1, share * 5.2 - gear)
      revs += ((car ? 0.18 + 0.5 * within + 0.06 * gear + (car.sliding ? 0.2 : 0) + Math.max(0, throttle) * 0.2 : 0) - revs) * 0.16
      const low = car?.kind === 'ctb-bus' ? 24 : car?.kind === 'tuktuk' || car?.kind === 'scooter' ? 62 : 40, hz = low * (1 + revs * 3.1), load = car ? 0.45 + 0.55 * Math.abs(throttle) : 0
      ramp(output.gain, muted ? 0 : 0.6 * volume)
      ramp(motor.hz, hz)
      ramp(exhaust.hz, hz * 0.5)
      ramp(whine.hz, hz * 2.01)
      ramp(motor.cutoff!, 190 + revs * 950 * load)
      ramp(exhaust.cutoff!, 140 + revs * 420)
      ramp(motor.volume, load * 0.14)
      ramp(exhaust.volume, load * (low > 50 ? 0.13 : 0.09))
      ramp(whine.volume, load * revs * 0.03)
      for (const n of horn) ramp(n.volume, honk ? 0.13 : 0, 0.012)
      ramp(siren.hz, 860 + 330 * Math.sin(now * 3.1))
      ramp(siren.volume, near * near * 0.13)
      ramp(tyres.volume, car?.sliding && pace > 3 ? 0.2 : 0, 0.06)
      ramp(tyres.hz, 850 + pace * 16)
      ramp(wind.volume, Math.min(0.1, pace * pace * 0.00013))
      ramp(surf.hz, coastal ? 920 + 280 * Math.sin(now * 0.78) : 340)
      ramp(surf.volume, coastal ? 0.12 + 0.04 * Math.sin(now * 0.78) : 0.085)
    },
  }
}
export class Sound {
  muted = false
  volume = 0.8
  private ctx?: AudioContext
  private graph?: ReturnType<typeof synth>
  constructor() {
    const start = () => {
      if (!window.AudioContext) return
      if (!this.ctx) {
        this.ctx = new AudioContext()
        this.graph = synth(this.ctx)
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
  update(scene: Omit<Scene, 'muted' | 'volume'>) { this.graph?.update({ ...scene, muted: this.muted, volume: this.volume }) }
  /** Quiet while the game waits. */
  hush() { this.graph?.update({ car: null, throttle: 0, honk: false, siren: 0, coastal: false, muted: true, volume: 0 }) }
  play(noise: Noise, volume = 1) {
    if (!this.muted && this.graph && volume > 0.02) this.graph.noises[noise](Math.min(1.4, volume) * Math.min(1, this.volume * 1.4))
  }
}
