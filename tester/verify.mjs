// Drives the running app in headless Chromium with real WebGL and saves screenshots to tester/out/.
// Usage: pnpm dev (or pnpm preview) in one terminal, then pnpm verify [url]
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { chromium } from 'playwright'
import { placesOf } from '../web/src/places.ts'
import { follow, streetAhead } from './streets.mjs'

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
const problems = []
const manifest = await (await fetch(new URL('tiles/manifest.json', url))).json()
const places = placesOf(manifest), titles = places.map(({ name, sight }) => (sight ? `${name} / ${sight}` : name))

/** A page with the app running, and the things every stage does with it. */
async function open(options) {
  const context = await browser.newContext(options), page = await context.newPage()
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`) })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))
  const sim = () => page.evaluate(() => {
    const { position, speed, heading, collisions, lastHit, loadedTiles, pendingTiles, drawCalls, triangles, traffic } = window.sim
    return { ...position, speed, heading, collisions, lastHit, loadedTiles, pendingTiles, drawCalls, triangles, traffic }
  })
  const settled = () => page.waitForFunction(() => window.sim?.loadedTiles > 0 && window.sim.pendingTiles === 0, null, { timeout: 60_000 })
  /** Is the arrow on the minimap where the player is, and does it point where the player is heading? */
  const arrow = () => page.evaluate(({ x0, z0, span }) => {
    const map = document.querySelector('.map'), { position, heading } = window.sim, scale = map.width / span, unit = map.width / map.clientWidth * (map.clientWidth > 160 ? 1 : 0.85)
    const copy = document.createElement('canvas'), paper = copy.getContext('2d', { willReadFrequently: true })
    copy.width = copy.height = map.width
    paper.drawImage(map, 0, 0)
    const red = (along) => {
      const x = (position.x - x0) * scale + Math.sin(heading) * along * unit, y = (position.z - z0) * scale - Math.cos(heading) * along * unit
      const [r, g, b] = paper.getImageData(Math.round(x), Math.round(y), 1, 1).data
      return r > 180 && g < 90 && b < 90
    }
    return red(0) && red(5.5) && !red(-5.5)
  }, { x0: manifest.grid.x0, z0: manifest.grid.z0, span: manifest.grid.n * manifest.tileSize })
  /** Inspect the five landmark streets with the test harness. No in-game travel links. */
  const tour = async (pull) => {
    check(await page.locator('.places, #hud a[href^="#"]').count() === 0, 'no fast-travel controls')
    for (const [i, { slug, start }] of places.entries()) {
      await page.evaluate(({ x, z, heading }) => window.sim.teleport(x, z, heading), start)
      await settled()
      await page.waitForTimeout(700)
      const at = await sim(), pointing = await arrow()
      await page.screenshot({ path: `${out}street-${slug}${options.hasTouch ? '-mobile' : ''}.png` })
      await pull()
      const after = await sim(), moved = Math.hypot(after.x - at.x, after.z - at.z)
      check(Math.hypot(at.x - start.x, at.z - start.z) < 1 && Math.abs(at.heading - start.heading) < 0.01 && pointing && moved > 1 && after.collisions === at.collisions,
        `${titles[i]} has the arrow on the map and ${moved.toFixed(1)} m of clear road ahead`)
    }
  }
  return { context, page, sim, settled, arrow, tour }
}

const { page, context, sim, settled, arrow, tour } = await open({ viewport: { width: 1440, height: 810 } })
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
await page.screenshot({ path: `${out}desktop-hud.png` })
check(await page.locator('.hint').isVisible() && !(await page.locator('.pedals').isVisible()), 'desktop shows the keyboard hint and no thumb controls')

// Drive north with real key presses, following the street and braking for traffic like anyone would.
const scene = JSON.parse(inflateRawSync(await (await fetch(new URL(`tiles/${manifest.scene.file}?v=${manifest.rev}`, url))).bytes())), street = streetAhead(scene, start, 200)
let state = start, at = 0, travelled = 0, lost = 0, looks = 0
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
  if (!(looks++ % 10) && !(await arrow())) lost++
  const next = follow(street, at, state), want = next.steer > 0 ? 'KeyD' : next.steer < 0 ? 'KeyA' : null
  at = next.at
  travelled = at / 2
  await press(next.brake ? 'Space' : 'KeyW')
  if (want !== steering) {
    if (steering) await page.keyboard.up(steering)
    if (want) await page.keyboard.down(want)
    steering = want
  }
}
if (steering) await page.keyboard.up(steering)
await page.keyboard.up(pedal)
check(travelled >= 150, `drove ${travelled.toFixed(0)} m north in ${((Date.now() - began) / 1000).toFixed(1)} s, z ${start.z.toFixed(0)} to ${state.z.toFixed(0)}, arriving at ${(state.speed * 3.6).toFixed(0)} km/h, braked for traffic ${waits} times`)
if (travelled < 150) console.log('      around it:', JSON.stringify({ x: state.x, z: state.z, heading: state.heading, traffic: state.traffic.filter((c) => Math.hypot(c.x - state.x, c.z - state.z) < 20) }))
const fps = (await page.evaluate(() => window.frameCount)) / ((Date.now() - began) / 1000)
check(fps >= FLOOR, `${fps.toFixed(0)} fps while driving (display rate), ${state.drawCalls} draw calls, ${(state.triangles / 1e3).toFixed(0)} k triangles in all passes`)
check(state.collisions === 0, `${state.collisions} collisions on the way${state.collisions ? `, last with ${state.lastHit}` : ''}`)

check(await page.locator('.heat').getAttribute('aria-label') === '0 wanted stars', 'driving down the road is not a crime')
check(lost === 0, `the minimap arrow matched position and heading in ${Math.ceil(looks / 10) - lost} of ${Math.ceil(looks / 10)} looks along the way`)
check(await page.locator('.hint').isHidden(), 'the hint is gone once driving')
await tour(async () => { await page.keyboard.down('KeyW'); await page.waitForTimeout(1200); await page.keyboard.up('KeyW') })

const visit = async (x, z, degrees) => {
  await page.evaluate(([x, z, h]) => window.sim.teleport(x, z, h), [x, z, (degrees * Math.PI) / 180])
  await page.waitForTimeout(200)
  await settled()
  await page.waitForTimeout(500)
}
// Hold full throttle at an obstacle whose line is known from the source data, and keep pushing after the hit. Neither line
// runs with the grid, so it scrapes along while it pushes: what counts is how far off the line it stays.
const ram = async (kind, x, z, degrees, [ax, az, bx, bz]) => {
  await visit(x, z, degrees)
  await page.keyboard.down('KeyW')
  await page.waitForFunction(() => window.sim.lastHit, null, { timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(2000)
  const end = await sim(), { lastHit } = end, off = (at) => ((bx - ax) * (at.z - az) - (bz - az) * (at.x - ax)) / Math.hypot(bx - ax, bz - az)
  await page.keyboard.up('KeyW')
  const gap = Math.sign(off({ x, z })) * off(end)
  check(lastHit === kind && gap > 0.5 && gap < 3, `full throttle into ${kind}: hit ${lastHit}, held ${gap.toFixed(1)} m short of it`)
}
await ram('water', -60, 260, 270, [-91.9, 280.6, -130.3, 159.5]) // Galle Face Green into the Indian Ocean
await ram('building', -90, -51, 90, [-51.3, -21.1, -76.1, -97.1]) // One Galle Face mall, west facade

// Framed views: the player waits nearby so the right tiles are loaded, the camera is placed by hand.
await page.addStyleTag({ content: '#hud { display: none !important }' })
const portrait = async (name, [x, z, degrees], from, to, fov) => {
  await visit(x, z, degrees)
  await page.evaluate(([from, to, fov]) => window.sim.look(from, to, fov), [from, to, fov])
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${out}${name}.png` })
}
await portrait('beira-lake', [1105, 1150, 0], [1012, 6.5, 1196], [1049, 19, 1106], 42) // Seema Malaka with the Lotus Tower behind
await portrait('beira-bridge', [-272, -326, -18], [-300, 2.6, -318], [-260, 4, -311], 50) // Galle Face Centre Road over the lake's outlet
await portrait('red-mosque', [716, -1300, 141], [700, 13, -1263], [740, 13, -1261], 55) // Jami Ul-Alfar over 2nd Cross Street
await portrait('fort-skyline', [-120, 20, 0], [-210, 18, 60], [-110, 50, -640], 50) // over Galle Face beach to the World Trade Center
await portrait('tuk-tuk-street', [845, -1164, -115], [840, 1.45, -1163.4], [845.6, 1.05, -1163.9], 52) // a Pettah shopping street

await context.close()

// A phone. Real touch points, sent the way the browser gets them from a screen.
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }
{
  const { page, context, sim, settled, tour } = await open(phone)
  await page.goto(new URL('?test=1', url).href)
  await settled()
  await page.waitForTimeout(1000)
  await page.screenshot({ path: `${out}mobile-hud.png` })

  const cdp = await context.newCDPSession(page), fingers = new Map()
  const send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers.values()] })
  const middle = async (selector) => { const b = await page.locator(selector).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
  const down = async (id, at) => { fingers.set(id, { ...at, id }); await send('touchStart') }
  const slide = async (id, dx) => { fingers.get(id).x += dx; await send('touchMove') }
  const lift = async (id) => { fingers.delete(id); await send('touchEnd') }

  // Nothing may sit on top of anything else, on any common phone or tablet, upright or sideways.
  const parts = ['.wallet', '.settings', '.actions', '.jobs', '.map', '.pad', '[data-pedal=go]', '[data-pedal=brake]', '.restart', '.speed', '.hint', '.credit']
  for (const [width, height] of [[390, 844], [320, 568], [360, 740], [430, 932], [844, 390], [667, 375], [820, 1180]]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(150)
    const boxes = await Promise.all(parts.map(async (p) => ({ p, ...(await page.locator(p).boundingBox()) }))), clashes = []
    for (const [i, a] of boxes.entries()) {
      if (!a.width || a.x < 0 || a.y < 0 || a.x + a.width > width || a.y + a.height > height) clashes.push(`${a.p} off screen`)
      for (const b of boxes.slice(i + 1)) if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) clashes.push(`${a.p} on ${b.p}`)
    }
    check(!clashes.length, `${width} x ${height}: ${clashes.join(', ') || 'map, controls, wallet and credits all clear of each other'}`)
  }
  await page.setViewportSize(phone.viewport)
  await page.waitForTimeout(300)

  const start = await sim(), pad = await middle('.pad'), go = await middle('[data-pedal=go]'), brake = await middle('[data-pedal=brake]')
  await down(1, go)
  await page.waitForTimeout(1500)
  const rolling = await sim()
  check(rolling.speed > 3 && Math.abs(rolling.heading - start.heading) < 0.01, `holding Go: ${(rolling.speed * 3.6).toFixed(0)} km/h after 1.5 s, straight ahead`)
  check(await page.locator('.hint').isHidden(), 'the hint is gone once driving')
  await down(2, pad)
  await slide(2, 14)
  await page.waitForTimeout(500)
  const right = await sim()
  await slide(2, -28)
  await page.waitForTimeout(900)
  const left = await sim()
  await lift(2)
  check(right.heading > rolling.heading + 0.01 && left.heading < right.heading - 0.01 && left.speed > rolling.speed * 0.8, `second thumb on the pad while holding Go: right ${((right.heading - rolling.heading) * 57.3).toFixed(0)} degrees, then left ${((right.heading - left.heading) * 57.3).toFixed(0)}`)
  await slide(1, brake.x - go.x)
  await page.waitForTimeout(500)
  const slowing = await sim()
  await page.waitForTimeout(2200)
  const back = await sim()
  await lift(1)
  check(slowing.speed < left.speed - 2 && back.speed < -0.5, `rolling the thumb from Go to Brake: ${(left.speed * 3.6).toFixed(0)} to ${(slowing.speed * 3.6).toFixed(0)} km/h in half a second, then reverse`)
  await page.waitForTimeout(4500)
  check((await sim()).speed === 0, 'thumbs off: it rolls to a stop')
  await page.locator('.restart').tap()
  await page.waitForTimeout(200)
  const again = await sim()
  check(Math.hypot(again.x - start.x, again.z - start.z) < 0.5, 'Restart goes back to where it began')
  await tour(async () => { await down(1, go); await page.waitForTimeout(1200); await lift(1) })
  await context.close()
}
{
  const { page, context, sim, settled } = await open(phone)
  await page.goto(new URL('#lotus-tower', url).href)
  await settled()
  const at = await sim()
  check(Math.hypot(at.x - manifest.spawn.x, at.z - manifest.spawn.z) < 1, 'an old landmark link leaves the starting point unchanged')
  check(await page.evaluate(() => !('teleport' in window.sim)), 'no position controls in the normal game')
  await page.evaluate(() => { location.hash = 'pettah' })
  await page.waitForTimeout(500)
  const after = await sim()
  check(Math.hypot(after.x - at.x, after.z - at.z) < 0.1, 'changing the URL fragment cannot move the player')
  await context.close()
}

console.log('page problems:', problems.length ? problems : 'none')
check(problems.length === 0, `${problems.length} console or page errors`)
await browser.close()

// Frame rate without the display's cap, at normal and at retina density, in the heaviest places.
const free = await chromium.launch({ args: [...gpu, '--disable-frame-rate-limit', '--disable-gpu-vsync'] })
for (const [device, options] of [['desktop at 1x', { viewport: { width: 1440, height: 810 } }], ['desktop at 2x', { viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 }], ['phone size at 3x', phone]]) {
  const p = await free.newPage(options)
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
    check(rate >= FLOOR, `${place}, ${device}: ${rate.toFixed(0)} fps uncapped, rendered at ${sharpness}x`)
  }
  await p.close()
}
await free.close()
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1) }
