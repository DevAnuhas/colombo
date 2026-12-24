import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { handling } from '../web/src/game/Handling.ts'

const url = process.argv[2] || 'http://localhost:4173/'
const out = fileURLToPath(new URL('./out/', import.meta.url))
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] })
const problems = []

async function exercise(mobile) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 810 }
  const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 3 : 1 })
  page.setDefaultTimeout(15000)
  page.on('pageerror', (err) => problems.push(err.stack))
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  page.on('requestfailed', (r) => problems.push(r.url()))
  const check = (fn, description) => page.waitForFunction(fn).then(() => console.log('pass', description))
  const settled = async () => {
    await page.waitForFunction(
      () => window.sim?.loadedTiles > 0 && !window.sim.pendingTiles && !document.documentElement.classList.contains('loading'),
    )
    await page.waitForTimeout(350)
  }
  const action = (key, selector) => (mobile ? page.tap(selector) : page.keyboard.press(key))
  const shot = (name) => page.screenshot({ path: out + name + '.png', scale: 'css' })
  const cdp = await page.context().newCDPSession(page)
  const touch = async (selector) => {
    if (!selector) return cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    const b = await page.locator(selector).boundingBox()
    return cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }] })
  }
  const drive = (on) => (mobile ? touch(on ? '[data-pedal="go"]' : null) : page.keyboard[on ? 'down' : 'up']('w'))
  const enter = () => action('f', '#interact')
  const reset = async () => {
    await action('r', '.restart')
    await settled()
  }
  const noOverlap = async () => {
    const clashes = await page.evaluate(() => {
      const controls = Array.from(
        document.querySelectorAll(
          '.map,.settings,.wallet,.pad,.pedals,.actions,.jobs,.speed,.restart,.objective,.credit,.radar,.notice,.guide,.hint',
        ),
      )
        .filter((n) => getComputedStyle(n).visibility !== 'hidden' && n.offsetWidth)
        .map((n) => [n.className, n.getBoundingClientRect()])
      const errors = []
      for (const [i, [a, u]] of controls.entries()) {
        if (u.x < -0.1 || u.y < -0.1 || u.right > innerWidth + 0.1 || u.bottom > innerHeight + 0.1) errors.push(a + ' off screen')
        for (const [b, v] of controls.slice(i + 1))
          if (u.left < v.right && u.right > v.left && u.top < v.bottom && u.bottom > v.top) errors.push(a + ' overlaps ' + b)
      }
      return errors
    })
    assert.deepEqual(clashes, [])
  }
  await page.goto(new URL('?test=1', url).href)
  await settled()
  assert.equal(await page.locator('.places, #hud a[href^="#"]').count(), 0)
  console.log(
    viewport,
    await page.evaluate(() => {
      const gl = document.querySelector('#view').getContext('webgl2')
      return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
    }),
  )
  await check(() => window.sim.pedestrians >= 60 && window.sim.pedestrians <= 80, 'sidewalk crowd')
  await action('t', '#time')
  await check(() => window.sim.timeOfDay === 'Golden Hour', 'golden hour')
  await page.waitForTimeout(2100)
  await noOverlap()
  if (!mobile) await shot('realism-golden-hour')
  await action('h', '#horn')
  await check(() => window.sim.honking, 'horn')
  await enter()
  await check(() => window.sim.mode === 'onfoot' && !window.sim.vehicle, 'exit')
  await page.waitForTimeout(770)
  if (!mobile) await shot('gta-onfoot-street')
  await action('Space', '[data-pedal=brake]')
  await check(() => window.sim.jumpHeight > 0.3, 'jump')
  await page.waitForTimeout(900)
  await enter()
  await check(() => window.sim.vehicle === 'tuktuk', 're-enter parked tuk-tuk')
  await action('m', '#hustle')
  await check(() => window.sim.mission === 'hustle' && window.sim.route.length > 1, 'fare and live route')
  await page.waitForTimeout(700)
  await noOverlap()
  if (mobile) await shot('gta-mobile-hud')
  // Count presented frames during motion independently of the game's fps counter.
  await drive(true)
  const fps = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let frames = 0
        requestAnimationFrame((start) => {
          const tick = (now) => {
            frames++
            if (now - start > 4500) resolve((frames * 1000) / (now - start))
            else requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        })
      }),
  )
  await drive(false)
  console.log(
    'driving FPS',
    fps.toFixed(1),
    await page.evaluate(() => ({ quality: sim.graphicsQuality, ratio: sim.pixelRatio, speed: sim.speed, reported: sim.fps })),
  )
  assert.ok(fps >= (mobile ? 30 : 45))
  await check(() => window.sim.speed > 4, 'accelerate')
  if (mobile) await touch('[data-pedal=brake]')
  else await page.keyboard.down('Space')
  await check(() => window.sim.speed < 1.5, 'brake')
  if (mobile) await touch(null)
  else await page.keyboard.up('Space')
  // Use the inspection coordinates to test distant objectives without timing a city crossing.
  const visitGoal = async () => {
    await page.evaluate(() => {
      const { x, z } = window.sim.waypoint
      window.sim.teleport(x, z)
    })
    await page.waitForTimeout(150)
    await settled()
  }
  if (await page.evaluate(() => document.querySelector('.objective strong').textContent.includes('passenger'))) await visitGoal()
  await check(() => document.querySelector('.objective strong').textContent.includes('Fort Station'), 'pickup')
  await visitGoal()
  await check(() => window.sim.LKR > 0 && !window.sim.mission, 'drop-off and speed bonus')
  await reset()
  await action('g', '#run')
  await check(() => window.sim.mission === 'run', 'checkpoint job')
  await visitGoal()
  await check(() => document.querySelector('.objective strong').textContent.includes('Gate 1 /'), 'race timer')
  if (!mobile) {
    for (let i = 0; i < 13; i++) await visitGoal()
    await check(() => !window.sim.mission && window.sim.LKR > 1200, 'checkpoint payout')
  }
  await reset()
  await action('t', '#time')
  await check(() => window.sim.timeOfDay === 'Night', 'night')
  if (!mobile) {
    await page.evaluate(() => sim.teleport(1187.8, 726.6, (25 * Math.PI) / 180))
    await settled()
    await page.mouse.move(740, 350)
    await page.mouse.down()
    await page.mouse.move(739, 317, { steps: 6 })
    await page.waitForTimeout(1800)
    await shot('realism-night-colombo')
    await page.mouse.up()
    await reset()
  }
  await action('v', '#sound')
  await check(() => window.sim.muted, 'mute')
  await action('v', '#sound')
  await check(() => !window.sim.muted, 'unmute')
  const original = await page.evaluate(() => sim.graphicsQuality)
  for (let i = 0; i < 3; i++) {
    await action('q', '#quality')
    await page.waitForTimeout(360)
  }
  assert.equal(await page.evaluate(() => sim.graphicsQuality), original)
  await page.evaluate(() => sim.teleport(-60, 260, 0))
  await settled()
  await drive(true)
  await check(() => window.sim.wantedStars === 1 && window.sim.patrols.length > 0, 'pavement offence and patrol')
  await noOverlap()
  if (!mobile) {
    await check(() => sim.wantedStars === 3 && sim.patrols.length >= 2, 'repeat offences bring reinforcements')
    await drive(false)
    // Set up beside the door. Require a real F press to claim the car.
    const approach = async (patrol) => {
      await enter()
      await check(() => sim.mode === 'onfoot', 'exit before takeover')
      const kind = await page.evaluate(
        ({ patrol, handling }) => {
          const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
          const from = { ...sim.position }
          const c = (patrol ? [...sim.patrols] : [...sim.traffic]).sort((a, b) => gap(a, from) - gap(b, from))[0]
          // F takes whatever is closest, so stand right beside it, on the side with more room.
          const others = [...sim.parked, ...sim.patrols, ...sim.traffic].filter((o) => gap(o, c) > 0.01)
          const room = (at) => Math.min(...others.map((o) => gap(o, at) - handling[o.kind].radius))
          const [side] = [1, -1]
            .map((s) => s * (handling[c.kind].radius + 0.6))
            .map((d) => ({ x: c.x + d * Math.cos(c.heading), z: c.z + d * Math.sin(c.heading) }))
            .sort((a, b) => room(b) - room(a))
          sim.teleport(side.x, side.z, c.heading)
          return c.kind
        },
        { patrol, handling },
      )
      await enter()
      await page.waitForFunction((k) => sim.vehicle === k, kind)
      console.log('pass takeover', kind)
    }
    await approach(true)
    await page.waitForTimeout(650)
    await page.evaluate(() => sim.teleport(1124, 1102, 0))
    await settled()
    await page.waitForFunction(() => sim.wantedStars === 0 && !sim.patrols.length, null, { timeout: 23000 })
    console.log('pass out-of-sight cooldown')
    await reset()
    await approach(false)
    await check(() => sim.wantedStars === 1, 'traffic theft reported')
  }
  await drive(false)
  await reset()
  await check(() => !window.sim.wantedStars && !window.sim.mission && !window.sim.speed, 'reset')
  if (!mobile) {
    await enter()
    await page.keyboard.down('Shift')
    await page.keyboard.down('ArrowUp')
    await check(() => window.sim.speed > 5, 'sprint')
    await page.waitForTimeout(620)
    await page.keyboard.up('ArrowUp')
    await page.keyboard.down('d')
    await check(() => {
      const s = sim.parked.find((c) => c.kind === 'scooter')
      return Math.hypot(sim.position.x - s.x, sim.position.z - s.z) < 2.2
    }, 'walk to scooter')
    await page.keyboard.up('d')
    await page.keyboard.up('Shift')
    await enter()
    await check(() => window.sim.vehicle === 'scooter' && window.sim.wantedStars === 1, 'take scooter')
  }
  await page.close()
}

try {
  await exercise(false)
  await exercise(true)
  assert.deepEqual(problems, [])
  console.log('0 console, page or request errors')
} finally {
  if (problems.length) console.error(problems.slice(0, 5))
  await browser.close()
}
