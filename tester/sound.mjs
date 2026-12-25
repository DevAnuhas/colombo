/**
 * Plays scenes through the game's mixer faster than real time and saves them to tester/out/sound-*.wav, to listen to. Fails
 * when one is silent or clips, or when an engine does not rev up as the vehicle does.
 */
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../web', import.meta.url)), out = fileURLToPath(new URL('./out/', import.meta.url))
mkdirSync(out, { recursive: true })
const server = await createServer({ root, configFile: root + '/vite.config.ts', logLevel: 'error', server: { port: 0 } })
await server.listen()
const browser = await chromium.launch(), page = await browser.newPage()
page.on('pageerror', (e) => { throw e })
await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }))
await page.goto(server.resolvedUrls.local[0] + 'blank')

/** Runs in the page. A scene is a function of time, plus what happens when. */
async function render(name) {
  const { Mixer } = await import('/src/game/Audio.ts')
  const go = (t, from, over, top) => top * (1 - (1 - Math.min(1, Math.max(0, (t - from) / over))) ** 1.7)
  const drive = (kind, top, over) => ({ long: over + 5, at: (t) => { const lift = 1.2 + over, v = t < lift ? go(t, 1.2, over, top) : Math.max(0, top - (t - lift) * top * 0.24); return { car: { kind, speed: v, sliding: false }, throttle: t > 1.2 && t < lift ? 1 : 0, horn: t > lift + 1.4 && t < lift + 1.9 ? { kind } : null } }, events: [] })
  const pass = (id, kind, from, speed, z) => (t) => ({ id, kind, speed: Math.abs(speed), x: (t - from) * speed, z })
  const cars = [pass(1, 'tuktuk', 3, 9, -5), pass(2, 'ctb-bus', 6, -8, -9), pass(3, 'hatch', 8, 13, -5), pass(4, 'scooter', 5, -11, -8)]
  const scenes = {
    tuktuk: drive('tuktuk', 17, 9), hatch: drive('hatch', 33, 11), bus: drive('ctb-bus', 17, 10), scooter: drive('scooter', 22, 7),
    mayhem: {
      long: 15,
      at: (t) => ({ car: null, throttle: 0, horn: null, siren: t > 10.5 ? Math.min(0.95, (t - 10.5) / 4) : 0, others: cars.map((c) => c(t)) }),
      events: [[8.2, 'crash', 1.1, { x: 6, z: -5 }], [8.5, 'woman', 1, { x: 9, z: -2 }], [8.6, 'man', 1, { x: 2, z: -4 }], [8.8, 'gasp', 1, { x: -3, z: -2 }], [9.3, 'woman', 1, { x: -8, z: -3 }], [10.4, 'man', 1, { x: 12, z: -6 }], [11.6, 'shot', 1, { x: 20, z: -20 }], [12.2, 'shot', 1, { x: 4, z: -4 }], [12.5, 'woman', 1, { x: 5, z: -9 }], [13, 'hurt', 1, { x: 3, z: -3 }]],
    },
    crashes: { long: 7, at: () => ({ car: null, throttle: 0, horn: null }), events: [[0.6, 'crash', 0.3], [1.6, 'crash', 0.6], [2.9, 'crash', 1.1], [4.6, 'crash', 1.1]] },
  }
  const { long, at, events } = scenes[name], ctx = new OfflineAudioContext(2, long * 44100, 44100), mixer = new Mixer(ctx), queue = [...events], STEP = 1 / 30
  await mixer.load()
  const tick = (t) => {
    mixer.update(STEP, { siren: 0, coastal: false, ear: { x: 0, z: 0, heading: 0 }, others: [], ...at(t) }, 0.8)
    while (queue.length && queue[0][0] <= t) mixer.play(...queue.shift().slice(1))
  }
  tick(0)
  for (let t = STEP; t < long - STEP; t += STEP) ctx.suspend(t).then(() => { tick(t); ctx.resume() })
  const tape = await ctx.startRendering(), l = tape.getChannelData(0), r = tape.getChannelData(1), pcm = new Int16Array(l.length * 2)
  let peak = 0
  for (let i = 0; i < l.length; i++) { peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i])); pcm[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767; pcm[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767 }
  const loud = (a, b) => { let s = 0; const x = l.subarray(a * 44100, b * 44100); for (const v of x) s += v * v; return Math.sqrt(s / x.length) }
  let text = ''
  const bytes = new Uint8Array(pcm.buffer)
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return { peak, start: loud(0.5, 1.1), later: loud(long * 0.5, long * 0.6), wav: btoa(text) }
}
function save(name, pcm) {
  const h = Buffer.alloc(44)
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(176400, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  writeFileSync(`${out}sound-${name}.wav`, Buffer.concat([h, pcm]))
}
for (const name of process.argv[2] ? [process.argv[2]] : ['tuktuk', 'hatch', 'bus', 'scooter', 'mayhem', 'crashes']) {
  const { peak, start, later, wav } = await page.evaluate(render, name)
  save(name, Buffer.from(wav, 'base64'))
  console.log(name.padEnd(8), 'peak', peak.toFixed(2), ' idling', start.toFixed(3), ' halfway', later.toFixed(3))
  assert(later > 0.01, name + ' is silent')
  assert(peak < 1, name + ' clips')
  if (!['mayhem', 'crashes'].includes(name)) assert(later > start * 1.3, name + ' does not rev up')
}
await browser.close()
await server.close()
