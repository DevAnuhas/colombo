/**
 * Recordings -> web/src/sounds. Needs ffmpeg. Downloads land in data/sounds, which is ignored by Git.
 *
 * An engine loop has to hold one pitch, but the best recordings speed up and slow down. So each slice is followed by ear, as
 * it were: find the firing frequency over time, stretch the slice until that is constant, then close a whole number of
 * engine cycles into a ring. The game speeds the rings up and down and blends neighbours.
 *
 * Only CC0 and CC BY sources: the repository is public, and most sound libraries forbid passing on the files themselves.
 * Everybody is credited in web/public/credits.html; keep that in step.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile), root = fileURLToPath(new URL('..', import.meta.url)), raw = root + 'data/sounds/', out = root + 'web/src/sounds/'
const R = 44100
const EDGE = 0.1 // seconds of the ring repeated on both sides, because an MP3 decoder may shift the start

const freesound = (id, user) => `https://cdn.freesound.org/previews/${Math.floor(id / 1000)}/${id}_${user}-hq.mp3`
const tape = (name) => `https://archive.org/download/GOLD_TAPE_26_Crashes/${encodeURIComponent(name)}.flac`
const oga = (name) => `https://opengameart.org/sites/default/files/${name}`
const bsb = (id) => `https://bigsoundbank.com/UPLOAD/flac/${id}.flac`
const sources = {
  kangoo: freesound(425655, 4421503), mumbai: freesound(121885, 1799601), starts: freesound(339682, 5328817), rover: freesound(135505, 2461495),
  oaxaca: freesound(831721, 15729518), busback: freesound(418436, 6481539), ybr: freesound(499236, 10822323), cpi: freesound(97159, 1202376),
  galle: freesound(345017, 571436), waves: freesound(156598, 981371),
  mailbox: tape('G26-14-Car Crashing into Mailbox'), squeals: tape('G26-15-Car Crash and Tire Squeals'), truck: tape('G26-16-Truck Crash into Car'), windows: tape('G26-07-Windows Breaking'),
  skid: bsb(2368), slam: bsb(1526), bushorn: bsb(3594), carhorn: freesound(719428, 15107322), siren: oga('siren.mp3'), boom: oga('Chunky%20Explosion.mp3'),
  pistol: freesound(427592, 3094998), glock: freesound(828786, 15072041), reload: freesound(578596, 12805569), walk: freesound(727367, 15517073),
  woman1: oga('female_scream_1.ogg'), woman2: freesound(618193, 13349052), woman3: freesound(609973, 10386673), woman4: freesound(264918, 1118942), gasps: freesound(346213, 6228432),
  man1: freesound(547182, 129727), man2: freesound(547184, 129727), man3: freesound(547186, 129727), man4: freesound(547188, 129727), man5: freesound(547190, 129727),
  hurt1: freesound(547194, 129727), hurt2: freesound(547198, 129727), hurt3: freesound(547202, 129727), hurt4: freesound(547206, 129727), hurt5: freesound(547209, 129727),
  hits: oga('independent_nu_ljudbank-hits_and_punches.7z'), metal: oga('100-CC0-wood-metal-SFX.zip'),
}

/** Slices of engines: source, the second in the middle, seconds long, about how often it fires there in Hz. */
const engines = {
  car: {
    on: [['rover', 88.8, 2.4, 23.2], ['kangoo', 6.4, 1.5, 90], ['kangoo', 10, 1.8, 113], ['kangoo', 14, 1.8, 141], ['kangoo', 18, 1.6, 172], ['kangoo', 20.1, 1.2, 198]],
    off: [['rover', 104.8, 2, 23.3], ['kangoo', 27.3, 1.1, 93], ['kangoo', 25, 1.2, 127], ['kangoo', 22.2, 1.2, 173]],
  },
  tuktuk: { on: [['starts', 8.2, 1.6, 15.8], ['mumbai', 32.4, 2, 23.6], ['mumbai', 19.6, 1.4, 28], ['mumbai', 6.6, 2.2, 36], ['mumbai', 42.3, 1.6, 38.5]] },
  bus: { on: [['busback', 80, 2.4, 29.9], ['oaxaca', 4.7, 0.9, 62], ['oaxaca', 7.1, 1, 88], ['oaxaca', 11.8, 1.1, 118]] },
  bike: { on: [['ybr', 47.6, 2.2, 9.9], ['cpi', 2.55, 0.8, 40], ['cpi', 4.3, 1, 56]] },
}
/** Other things that go on for as long as they go on: source, from, seconds, blend, high-pass. */
const rings = { skid: ['skid', 0.25, 0.95, 0.3, 200], siren: ['siren', 3.56, 1.505, 0.012, 200], 'horn-car': ['carhorn', 2.09, 0.16, 0.05, 150], 'horn-bus': ['bushorn', 0.12, 0.62, 0.16, 120], 'horn-tuktuk': ['galle', 53.35, 0.9, 0.2, 500] }
const beds = { street: ['galle', 4.5, 30, 2.5], coast: ['waves', 3, 28, 4] }
/** Source, from, seconds. Several takes, so that nothing repeats itself straight away. */
const shots = {
  crash: [['squeals', 0.28, 0.62], ['truck', 1.12, 0.72], ['mailbox', 32.06, 1.5], ['squeals', 21.2, 1.5], ['truck', 1.8, 0.72]],
  bump: [['metal:metal_slam_01.ogg', 0, 0.55], ['metal:metal_hit_01.ogg', 0, 0.27], ['metal:metal_hit_03.ogg', 0, 0.4], ['metal:metal_sheet_01.ogg', 0, 0.44]],
  glass: [['windows', 0.34, 0.6], ['windows', 9.76, 0.24], ['windows', 14.88, 0.5]],
  shot: [['pistol', 0.03, 1.2], ['glock', 0, 1.1]],
  reload: [['reload', 0, 2.68]], boom: [['boom', 0, 4.6]],
  door: [['slam', 3.28, 0.42]], open: [['slam', 0.62, 0.35]],
  punch: [['hits:hit17.mp3.flac', 0, 0.5], ['hits:hit31.mp3.flac', 0, 0.5], ['hits:hit32.mp3.flac', 0, 0.5]],
  step: [['walk', 1.33, 0.22], ['walk', 2.7, 0.24], ['walk', 4, 0.2], ['walk', 4.28, 0.2]],
  man: [['man1', 0, 1.4], ['man2', 0, 1.1], ['man3', 0, 1.1], ['man4', 0, 0.8], ['man5', 0, 1.3]],
  woman: [['woman1', 0.6, 1.1], ['woman2', 0.1, 1.5], ['woman3', 0.15, 1.7], ['woman4', 0.2, 1], ['woman4', 5.4, 1.1], ['woman4', 7.3, 1.6]],
  gasp: [['gasps', 0.4, 0.8], ['gasps', 2.4, 0.65], ['gasps', 8.05, 0.55]],
  hurt: [['hurt1', 0, 0.45], ['hurt2', 0, 0.3], ['hurt3', 0, 0.26], ['hurt4', 0, 0.31], ['hurt5', 0, 0.33]],
}

async function fetchAll() {
  mkdirSync(raw, { recursive: true })
  const wanted = Object.entries(sources).filter(([name]) => !existsSync(raw + name))
  const next = async () => {
    for (let job; (job = wanted.pop()); ) {
      const [name, url] = job
      await run('curl', ['-sfL', '--retry', '3', '--connect-timeout', '8', '--speed-limit', '20000', '--speed-time', '8', '-o', `${raw}${name}.part`, url]).catch(() => { throw new Error('Could not download ' + url) })
      renameSync(`${raw}${name}.part`, raw + name)
    }
  }
  await Promise.all(Array.from({ length: 6 }, next))
  for (const pack of ['hits', 'metal'])
    if (!existsSync(raw + pack + '.d')) {
      mkdirSync(raw + pack + '.d')
      await run('bsdtar', ['-xf', raw + pack, '-C', raw + pack + '.d'])
    }
}
function locate(name) {
  const [pack, file] = name.split(':')
  if (!file) return raw + name
  const found = readdirSync(raw + pack + '.d', { recursive: true }).find((f) => f.split('/').pop() === file)
  if (!found) throw new Error('No ' + name)
  return `${raw}${pack}.d/${found}`
}
async function read(name, from, seconds, { rate = R, channels = 1, high = 20, low } = {}) {
  const filter = `highpass=f=${high}` + (low ? `,lowpass=f=${low}` : '')
  // Seek after decoding: MP3 seeks are off by up to a frame. The filter settles during the lead.
  const lead = Math.min(from, 0.25)
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', locate(name), '-af', `atrim=${from - lead}:${from + seconds},${filter}`, '-ac', channels, '-ar', rate, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 1 << 28 })
  const all = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + (stdout.length & ~3)))
  return all.slice(Math.round(lead * rate) * channels)
}
async function write(name, samples, channels = 1, rate = 96) {
  const job = run('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(R), '-ac', String(channels), '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate + 'k', '-map_metadata', '-1', out + name + '.mp3'])
  job.child.stdin.end(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength))
  await job
}

const rms = (x, a = 0, b = x.length) => { let sum = 0; for (let i = a; i < b; i++) sum += x[i] * x[i]; return Math.sqrt(sum / Math.max(1, b - a)) }
/** Turns it up to a loudness and rounds off what would clip. */
function level(x, target, from = rms(x)) {
  const gain = target / (from || 1)
  return x.map((v) => { const g = v * gain, a = Math.abs(g); return a < 0.7 ? g : Math.sign(g) * (0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28)) })
}

/** Follows the firing frequency outward from the middle and returns it as a smooth curve in seconds from the start. */
function follow(x, rate, guess, floor) {
  const step = 0.02, wide = Math.round(Math.max(0.12, 7 / guess) * rate), frames = Math.floor((x.length - wide) / (step * rate))
  const part = (at, hz) => {
    let re = 0, im = 0
    const w = (2 * Math.PI * hz) / rate
    for (let i = 0; i < wide; i++) { const h = x[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / wide)); re += h * Math.cos(w * i); im += h * Math.sin(w * i) }
    return Math.sqrt(Math.hypot(re, im))
  }
  // The beats and their overtones stand out from what lies between them; the rumble of the road does not.
  const strength = (at, hz) => {
    let sum = 0
    for (let k = 1; k <= 8 && k * hz < rate * 0.42; k++) if (k * hz > floor) sum += part(at, k * hz) - 0.5 * (part(at, (k - 0.3) * hz) + part(at, (k + 0.3) * hz))
    return sum
  }
  const best = (frame, near, reach) => {
    let top = -1, hz = near
    for (let f = near * (1 - reach); f <= near * (1 + reach); f *= 1.003) { const s = strength(Math.round(frame * step * rate), f); if (s > top) { top = s; hz = f } }
    return hz
  }
  const middle = frames >> 1, track = []
  track[middle] = best(middle, guess, 0.07)
  for (const way of [1, -1]) for (let i = middle + way; i >= 0 && i < frames; i += way) track[i] = best(i, track[i - way], 0.012)
  // A cubic through all of it: engines have flywheels, so whatever jumps is a mistake.
  const n = 4, m = Array.from({ length: n }, () => new Float64Array(n + 1)), half = (frames * step) / 2
  track.forEach((hz, i) => { const u = (i * step + wide / rate / 2) / half - 1; for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) m[r][c] += u ** (r + c); m[r][n] += hz * u ** r } })
  for (let c = 0; c < n; c++) for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k] }
  const curve = (t) => { const u = t / half - 1; let hz = 0; for (let r = 0; r < n; r++) hz += (m[r][n] / m[r][r]) * u ** r; return hz }
  const off = Math.sqrt(track.reduce((s, hz, i) => s + (hz / curve(i * step + wide / rate / 2) - 1) ** 2, 0) / frames)
  return { curve, off, wide: wide / rate }
}
/** Stretches it so that it fires `hz` times a second throughout. */
function steady(x, curve, hz) {
  const y = []
  for (let t = 1; t < x.length - 2; t += hz / curve(t / R)) {
    const i = Math.floor(t), f = t - i, [a, b, c, d] = [x[i - 1], x[i], x[i + 1], x[i + 2]]
    y.push(b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a))))
  }
  return Float32Array.from(y)
}
/** Evens out slow swells, which would pulse once per round. */
function even(x, channels = 1, seconds = 0.3) {
  const w = Math.round(seconds * R) * channels, sum = new Float64Array(x.length + 1)
  for (let i = 0; i < x.length; i++) sum[i + 1] = sum[i] + x[i] * x[i]
  const all = rms(x)
  return x.map((v, i) => { const a = Math.max(0, i - w), b = Math.min(x.length, i + w); return v * Math.min(3, all / Math.sqrt((sum[b] - sum[a]) / (b - a) + 1e-9)) })
}
/** The first `size` samples as a ring: what follows them fades into their beginning. */
function ring(x, size, blend, channels = 1) {
  const n = size * channels, m = Math.min(blend * channels, x.length - n)
  let ab = 0, aa = 0, bb = 0
  for (let i = 0; i < m; i++) { ab += x[i] * x[n + i]; aa += x[i] ** 2; bb += x[n + i] ** 2 }
  const alike = Math.max(0, ab / Math.sqrt(aa * bb + 1e-12)) // the same wave adds up, noise does not
  const y = x.slice(0, n)
  for (let i = 0; i < m; i++) { const a = i / m, b = 1 - a; y[i] = (x[i] * a + x[n + i] * b) / Math.sqrt(a * a + b * b + 2 * a * b * alike) }
  return { y, alike }
}
/** The length near `size` at which the end lines up best with the beginning. */
function meet(x, size, reach) {
  let top = -1, best = size
  for (let n = size - reach; n <= size + reach; n += 2) {
    const m = Math.min(x.length - n, Math.round(0.2 * R))
    let ab = 0, aa = 0, bb = 0
    for (let i = 0; i < m; i += 3) { ab += x[i] * x[n + i]; aa += x[i] ** 2; bb += x[n + i] ** 2 }
    const alike = ab / Math.sqrt(aa * bb + 1e-12)
    if (alike > top) { top = alike; best = n }
  }
  return best
}
const edged = (y, channels = 1) => { const e = Math.round(EDGE * R) * channels, z = new Float32Array(y.length + 2 * e), at = (i) => y[((i % y.length) + y.length) % y.length]; for (let i = 0; i < z.length; i++) z[i] = at(i - e); return z }

await fetchAll()
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const index = { edge: EDGE, engines: {}, rings: {}, takes: {} }

await Promise.all(Object.entries(engines).map(async ([bank, sides]) => {
  index.engines[bank] = {}
  for (const [side, slices] of Object.entries(sides))
    index.engines[bank][side] = await Promise.all(slices.map(async ([source, middle, seconds, guess], i) => {
      const pad = Math.max(0.12, 7 / guess), from = Math.max(0, middle - seconds / 2 - pad / 2), long = seconds + pad
      const rate = 3000, { curve, off } = follow(await read(source, from, long, { rate, low: 1200 }), rate, guess, source === 'kangoo' ? 60 : 0)
      const x = await read(source, from + pad / 2, seconds, { high: source === 'kangoo' ? 70 : 28 })
      const hz = curve(long / 2), flat = even(steady(x, (t) => curve(t + pad / 2), hz))
      const cycles = Math.max(2, 2 * Math.floor((flat.length / R) * 0.76 * hz * 0.5)), size = meet(flat, Math.round((cycles / hz) * R), Math.round(R / hz))
      const { y, alike } = ring(flat, size, Math.round(0.22 * flat.length)), name = `${bank}-${side}-${i}`
      await write(name, edged(level(y, 0.14)))
      console.log(`${name.padEnd(12)} ${hz.toFixed(1).padStart(6)} Hz  ${(size / R).toFixed(2)} s  pitch off ${(off * 100).toFixed(1)}%  seam alike ${alike.toFixed(2)}  moved ${((curve(pad / 2) / curve(long - pad / 2) - 1) * -100).toFixed(0)}%`)
      return { name, hz: +hz.toFixed(2), seconds: +(size / R).toFixed(5) }
    }))
}))
await Promise.all(Object.entries(rings).map(async ([name, [source, from, seconds, blend, high]]) => {
  const size = Math.round(seconds * R), { y } = ring(await read(source, from, seconds + blend, { high }), size, Math.round(blend * R))
  await write(name, edged(level(y, 0.16)))
  index.rings[name] = +(size / R).toFixed(5)
}))
await Promise.all(Object.entries(beds).map(async ([name, [source, from, seconds, blend]]) => {
  const size = Math.round(seconds * R), { y } = ring(await read(source, from, seconds + blend, { channels: 2, high: 40 }), size, Math.round(blend * R), 2)
  await write(name, edged(level(y, 0.1), 2), 2, 80)
  index.rings[name] = +(size / R).toFixed(5)
}))
await Promise.all(Object.entries(shots).map(async ([name, takes]) => {
  index.takes[name] = takes.length
  await Promise.all(takes.map(async ([source, from, seconds], i) => {
    const x = await read(source, from, seconds, { high: name === 'crash' || name === 'boom' ? 30 : 60 }), w = Math.round(0.05 * R)
    let loud = 0
    for (let a = 0; a + w <= x.length; a += w >> 1) loud = Math.max(loud, rms(x, a, a + w))
    const y = level(x, 0.3, loud), tail = Math.min(y.length * 0.35, 0.4 * R)
    for (let k = 0; k < tail; k++) y[y.length - 1 - k] *= Math.sin(((k / tail) * Math.PI) / 2) ** 2
    for (let k = 0; k < 90; k++) y[k] *= k / 90
    await write(`${name}-${i}`, y)
  }))
}))
writeFileSync(out + 'index.json', JSON.stringify(index, null, 1) + '\n')
console.log(readdirSync(out).length, 'files')
