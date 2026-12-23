import { handling, type Car } from './Handling'

/** All sources run through one user-gesture-unlocked graph. Gains ramp to avoid clicks. */
function synth(ctx: AudioContext) {
  const output = ctx.createGain()
  output.gain.value = 0
  output.connect(ctx.destination)
  const tone = (type: OscillatorType, frequency: number) => {
    const osc = ctx.createOscillator(),
      level = ctx.createGain()
    osc.frequency.value = frequency
    osc.type = type
    level.gain.value = 0
    osc.connect(level).connect(output)
    osc.start()
    return { hz: osc.frequency, volume: level.gain }
  }
  const motor = tone('triangle', 46),
    exhaust = tone('sawtooth', 23),
    horn = [tone('square', 394), tone('triangle', 496)]
  const siren = tone('sine', 690),
    tire = tone('triangle', 1300)
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  const surf = ctx.createBufferSource(),
    filter = ctx.createBiquadFilter(),
    gain = ctx.createGain()
  surf.loop = true
  surf.buffer = noise
  filter.type = 'lowpass'
  surf.connect(filter).connect(gain).connect(output)
  surf.start()
  return (muted: boolean, car: Car | null, honk: boolean, pursuit: boolean, coastal: boolean) => {
    const now = ctx.currentTime,
      ramp = (p: AudioParam, n: number) => p.setTargetAtTime(n, now, 0.045)
    const rpm = car ? Math.abs(car.speed) / handling[car.kind].max : 0
    const hz = (car?.kind === 'ctb-bus' ? 26 : 46) + 126 * rpm
    ramp(output.gain, muted ? 0 : 0.52)
    ramp(motor.hz, hz)
    ramp(exhaust.hz, hz * 0.51)
    ramp(motor.volume, car ? 0.072 + rpm * 0.13 : 0)
    ramp(exhaust.volume, car ? 0.021 + rpm * 0.027 : 0)
    for (const note of horn) ramp(note.volume, honk ? 0.115 : 0)
    ramp(siren.hz, 830 + 240 * Math.sin(now * 4.1))
    ramp(siren.volume, pursuit ? 0.086 : 0)
    ramp(tire.hz, 940 + rpm * 480 + Math.sin(now * 53) * 86)
    ramp(tire.volume, car?.braking && Math.abs(car.speed) > 6 ? 0.055 : 0)
    ramp(filter.frequency, coastal ? 920 + 280 * Math.sin(now * 0.78) : 340)
    ramp(gain.gain, coastal ? 0.12 + 0.04 * Math.sin(now * 0.78) : 0.085)
  }
}
export class Sound {
  muted = false
  private ctx?: AudioContext
  update?: ReturnType<typeof synth>
  constructor() {
    const start = () => {
      if (!window.AudioContext) return
      if (!this.ctx) {
        this.ctx = new AudioContext()
        this.update = synth(this.ctx)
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
}
