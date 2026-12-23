// Drives the running app in headless Chromium with real WebGL and saves screenshots to tester/out/.
// Usage: pnpm dev (or pnpm preview) in one terminal, then pnpm verify [url]
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const url = process.argv[2] ?? 'http://localhost:5173/'
const out = fileURLToPath(new URL('./out/', import.meta.url))
mkdirSync(out, { recursive: true })

const failures = []
const check = (ok, text) => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${text}`)
  if (!ok) failures.push(text)
}

const FLOOR = 45 // frames per second the app must hold
const gpu = ['--ignore-gpu-blocklist', process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=swiftshader']
const browser = await chromium.launch({ args: gpu })
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } })
const problems = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`) })
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))

const sim = () => page.evaluate(() => {
  const { position, speed, heading, collisions, lastHit, loadedTiles, pendingTiles, drawCalls, triangles, traffic } = window.sim
  return { ...position, speed, heading, collisions, lastHit, loadedTiles, pendingTiles, drawCalls, triangles, traffic }
})
const settled = () => page.waitForFunction(() => window.sim?.loadedTiles > 0 && window.sim.pendingTiles === 0, null, { timeout: 60_000 })

await page.goto(new URL('?test=1', url).href)
await settled()
console.log('renderer:', await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2')
  return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
}))
const start = await sim()
check(start.loadedTiles > 20, `${start.loadedTiles} tiles streamed in around the spawn`)
const moving = start.traffic.filter((c) => c.speed > 0.5).length
check(start.traffic.length >= 40 && start.traffic.length <= 60 && moving >= 40, `${start.traffic.length} ambient vehicles, ${moving} of them moving`)
await page.waitForTimeout(500)
await page.screenshot({ path: `${out}galle-face.png` })

// Drive north with real key presses, steering back to the line of the road and braking for traffic like anyone would.
const line = { x: start.x, z: start.z, heading: start.heading }
let state = start, travelled = 0
const began = Date.now()
let steering = null, pedal = 'KeyW', waits = 0
const press = async (key) => {
  if (key === pedal) return
  await page.keyboard.up(pedal)
  await page.keyboard.down(key)
  if (key === 'Space') waits++
  pedal = key
}
await page.evaluate(() => {
  window.frameCount = 0
  const count = () => { window.frameCount++; requestAnimationFrame(count) }
  count()
})
await page.keyboard.down('KeyW')
while (travelled < 150 && Date.now() - began < 90_000) {
  await page.waitForTimeout(40)
  state = await sim()
  const dx = state.x - line.x, dz = state.z - line.z
  travelled = dx * Math.sin(line.heading) - dz * Math.cos(line.heading)
  const drift = dx * Math.cos(line.heading) + dz * Math.sin(line.heading)
  const error = (line.heading - state.heading) - drift * 0.06
  const want = error > 0.02 ? 'KeyD' : error < -0.02 ? 'KeyA' : null
  const queue = state.traffic.some((c) => {
    const rx = c.x - state.x, rz = c.z - state.z, ahead = rx * Math.sin(state.heading) - rz * Math.cos(state.heading), side = rx * Math.cos(state.heading) + rz * Math.sin(state.heading)
    // Keep a car length to whoever is in front, and more the faster they are being approached.
    return ahead > 0 && Math.abs(side) < 2.4 && (ahead < 6.5 || (ahead < 9 + state.speed * 1.2 && c.speed < state.speed + 0.5))
  })
  await press(queue ? 'Space' : 'KeyW')
  if (want !== steering) {
    if (steering) await page.keyboard.up(steering)
    if (want) await page.keyboard.down(want)
    steering = want
  }
}
if (steering) await page.keyboard.up(steering)
await page.keyboard.up(pedal)
check(travelled >= 150, `drove ${travelled.toFixed(0)} m north in ${((Date.now() - began) / 1000).toFixed(1)} s, z ${start.z.toFixed(0)} to ${state.z.toFixed(0)}, arriving at ${(state.speed * 3.6).toFixed(0)} km/h, braked for traffic ${waits} times`)
const fps = (await page.evaluate(() => window.frameCount)) / ((Date.now() - began) / 1000)
check(fps >= FLOOR, `${fps.toFixed(0)} fps while driving (display rate), ${state.drawCalls} draw calls, ${(state.triangles / 1e3).toFixed(0)} k triangles in all passes`)
check(state.collisions === 0, `${state.collisions} collisions on the way${state.collisions ? `, last with ${state.lastHit}` : ''}`)

const visit = async (x, z, degrees) => {
  await page.evaluate(([x, z, h]) => window.sim.teleport(x, z, h), [x, z, (degrees * Math.PI) / 180])
  await page.waitForTimeout(200)
  await settled()
  await page.waitForTimeout(500)
}
// Hold full throttle at an obstacle whose x is known from the source data, and keep pushing after the hit.
const ram = async (kind, x, z, degrees, obstacle) => {
  await visit(x, z, degrees)
  await page.keyboard.down('KeyW')
  await page.waitForFunction(() => window.sim.lastHit, null, { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(2000)
  const { x: end, lastHit } = await sim()
  await page.keyboard.up('KeyW')
  const gap = Math.sign(obstacle - x) * (obstacle - end)
  check(lastHit === kind && gap > 0 && gap < 3, `full throttle into ${kind}: hit ${lastHit}, held ${gap.toFixed(1)} m short of it`)
}
await ram('water', -60, 260, 270, -98.4) // Galle Face Green into the Indian Ocean
await ram('building', -90, -51, 90, -61.1) // One Galle Face mall, west facade

// Framed views: the player waits nearby so the right tiles are loaded, the camera is placed by hand.
await page.addStyleTag({ content: '#hud { display: none !important }' })
const portrait = async (name, [x, z, degrees], from, to, fov) => {
  await visit(x, z, degrees)
  await page.evaluate(([from, to, fov]) => window.sim.look(from, to, fov), [from, to, fov])
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}${name}.png` })
}
await portrait('beira-lake', [1105, 1150, 0], [1012, 6.5, 1196], [1049, 19, 1106], 42) // Seema Malaka with the Lotus Tower behind
await portrait('fort-skyline', [-120, 20, 0], [-210, 18, 60], [-110, 50, -640], 50) // over Galle Face beach to the World Trade Center
await portrait('tuk-tuk-street', [845, -1164, -115], [840, 1.45, -1163.4], [845.6, 1.05, -1163.9], 52) // a Pettah shopping street

console.log('page problems:', problems.length ? problems : 'none')
check(problems.length === 0, `${problems.length} console or page errors`)
await browser.close()

// Frame rate without the display's cap, at normal and at retina density, in the heaviest places.
const free = await chromium.launch({ args: [...gpu, '--disable-frame-rate-limit', '--disable-gpu-vsync'] })
for (const deviceScaleFactor of [1, 2]) {
  const p = await free.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor })
  await p.goto(new URL('?test=1', url).href)
  for (const [place, x, z, degrees] of [['Galle Face', 74.8, 425.6, -20], ['Beira Lake', 828, 1157, 38], ['Pettah', 999, -1119, 8]]) {
    await p.evaluate(([x, z, h]) => window.sim?.teleport(x, z, h), [x, z, (degrees * Math.PI) / 180])
    await p.waitForTimeout(300)
    await p.waitForFunction(([x, z]) => window.sim?.pendingTiles === 0 && Math.hypot(window.sim.position.x - x, window.sim.position.z - z) < 3 || (window.sim?.teleport(x, z), false), [x, z], { timeout: 60_000 })
    await p.waitForTimeout(1500)
    const [rate, sharpness] = await p.evaluate(() => new Promise((done) => {
      const t = performance.now()
      let n = 0
      const tick = () => (++n, performance.now() - t < 3000 ? requestAnimationFrame(tick) : done([(n * 1000) / (performance.now() - t), window.sim.pixelRatio]))
      requestAnimationFrame(tick)
    }))
    check(rate >= FLOOR, `${place} at ${deviceScaleFactor}x: ${rate.toFixed(0)} fps uncapped, rendered at ${sharpness}x`)
  }
  await p.close()
}
await free.close()
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1) }
