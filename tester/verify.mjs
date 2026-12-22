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

const browser = await chromium.launch({
  args: ['--ignore-gpu-blocklist', process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } })
const problems = []
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`) })
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))

const sim = () => page.evaluate(() => {
  const { position, speed, heading, collisions, lastHit, loadedTiles, pendingTiles, drawCalls, triangles } = window.sim
  return { ...position, speed, heading, collisions, lastHit, loadedTiles, pendingTiles, drawCalls, triangles }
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
await page.waitForTimeout(500)
await page.screenshot({ path: `${out}galle-face.png` })

// Drive north with real key presses, steering back to the line of the road.
const line = { x: start.x, z: start.z, heading: start.heading }
let state = start, travelled = 0
const began = Date.now()
let steering = null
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
  if (want !== steering) {
    if (steering) await page.keyboard.up(steering)
    if (want) await page.keyboard.down(want)
    steering = want
  }
}
if (steering) await page.keyboard.up(steering)
await page.keyboard.up('KeyW')
check(travelled >= 150, `drove ${travelled.toFixed(0)} m north in ${((Date.now() - began) / 1000).toFixed(1)} s, z ${start.z.toFixed(0)} to ${state.z.toFixed(0)}, top speed ${(state.speed * 3.6).toFixed(0)} km/h`)
const fps = (await page.evaluate(() => window.frameCount)) / ((Date.now() - began) / 1000)
console.log(`info  ${fps.toFixed(0)} fps while driving, ${state.drawCalls} draw calls, ${(state.triangles / 1e3).toFixed(0)} k triangles`)
check(state.collisions === 0, `${state.collisions} collisions on the way`)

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
await ram('building', -90, -30, 90, -54) // One Galle Face mall, west facade

await visit(828, 1157, 38)
await page.screenshot({ path: `${out}beira-lake.png` })
await visit(-213, -184, -16)
await page.screenshot({ path: `${out}fort-skyline.png` })

console.log('page problems:', problems.length ? problems : 'none')
check(problems.length === 0, `${problems.length} console or page errors`)
await browser.close()
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1) }
