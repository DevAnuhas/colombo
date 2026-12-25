// Plays the game in headless Chromium with real keys, clicks and touches: menus, driving, crimes, the police, all four
// jobs, and the phone layout. Every scene has its own page, and three run at a time. Screenshots go to tester/out/.
// Usage: pnpm build && pnpm preview in one terminal, then pnpm verify:game [url] [scene...]
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const args = process.argv.slice(2), url = args[0]?.startsWith('http') ? args.shift() : 'http://localhost:4173/'
const out = fileURLToPath(new URL('./out/', import.meta.url)), AT_ONCE = 3
mkdirSync(out, { recursive: true })
const troubles = new Map() // what the pages of a scene complained about
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] })
const desktop = { viewport: { width: 1280, height: 720 } }, phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }

/** A page with the game running. `window.sim.game` is the game itself, which the scenes use to set things up, never to act. */
async function start(scene, options = desktop, query = '?test=1') {
  const context = await browser.newContext(options), page = await context.newPage(), problems = []
  troubles.set(scene, problems)
  page.setDefaultTimeout(20_000)
  page.on('pageerror', (e) => problems.push(e.stack))
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
  page.on('requestfailed', (r) => problems.push(r.url()))
  await page.goto(new URL(query, url).href)
  const settled = async () => {
    await page.waitForTimeout(150)
    await page.waitForFunction(() => window.sim?.loadedTiles > 0 && !sim.pendingTiles && !document.documentElement.classList.contains('loading') && !document.querySelector('.loader'), null, { timeout: 60_000 })
    await page.waitForTimeout(250)
  }
  await settled()
  await page.mouse.move(options.viewport.width / 2, options.viewport.height / 2)
  const pass = (what) => console.log(`pass  ${scene}: ${what}`)
  return {
    page, settled, pass, problems, ev: (f, a) => page.evaluate(f, a), wait: (ms) => page.waitForTimeout(ms), shot: (name) => page.screenshot({ path: `${out}game-${name}.png`, scale: 'css' }),
    key: (k) => page.keyboard.press(k), down: (k) => page.keyboard.down(k), up: (k) => page.keyboard.up(k),
    /** Wait for something to come true. */
    async until(what, f, arg, timeout = 20_000) {
      await page.waitForFunction(f, arg, { timeout }).catch(async () => { throw new Error(`${scene}: ${what}. Now: ${JSON.stringify(await page.evaluate(() => ({ stars: sim.stars, mode: sim.mode, hp: sim.health, money: sim.money, job: sim.job, objective: sim.objective, position: sim.position, speed: sim.speed })))}`) })
      pass(what)
    },
    /** Put the player somewhere without starting the world over. */
    async put(to, heading) {
      await page.evaluate(({ to, heading }) => { const { game } = sim; if (game.ride) { game.ride.teleport(to.x, to.z, heading ?? game.ride.heading); game.ride.speed = 0 } else game.foot.place(to.x, to.z, heading); game.onMove() }, { to, heading })
      await settled()
    },
    async done() {
      assert.deepEqual(problems, [], `${scene}: page errors`)
      await context.close()
    },
  }
}
const goal = () => sim.target
const begin = (id) => sim.game.jobs.starts.find((s) => s.id === id)

const scenes = {
  async menu() {
    const t = await start('menu', desktop, '?test=1&title=1'), { page, ev } = t
    assert.equal(await page.locator('.title h1 img').getAttribute('alt'), 'Colombo Theft Auto')
    assert.equal(await ev(() => sim.playing), false)
    await t.shot('title')
    await page.click('.title nav .main')
    await t.until('Play starts the game', () => sim.playing && document.querySelector('.menu').hidden)
    await t.down('w')
    await t.until('driving', () => sim.speed > 4)
    await t.key('m')
    await t.up('w')
    const before = await ev(() => sim.position)
    await t.wait(600)
    assert.deepEqual(await ev(() => sim.position), before, 'nothing moves while paused')
    t.pass('the map key stops time')
    await page.click('.pane canvas', { position: { x: 640, y: 420 } })
    await t.until('a click on the map sets a destination', () => sim.target && sim.route.length > 1)
    await t.shot('map')
    await page.click('.pause nav [data-go=Credits]')
    assert.ok(await page.locator('.pane a[href="https://www.openstreetmap.org/copyright"]').isVisible() && await page.locator('.pane a[href="./credits.html"]').isVisible(), 'the credits name the map data, which its licence asks for')
    t.pass('the credits name the map data')
    await page.click('.pause nav [data-go=Settings]')
    await page.click('[data-time=Night]')
    await page.click('[data-set=radar]')
    await page.click('[data-set=speed]')
    await page.click('.pause nav [data-go=play]')
    await t.until('settings apply', () => sim.timeOfDay === 'Night' && document.querySelector('.radar').hidden && /km\/h/.test(document.querySelector('.speed').textContent))
    await t.key('Escape')
    await t.until('Escape pauses', () => !sim.playing)
    await page.click('.pause nav [data-go=Settings]')
    await page.click('[data-set=radar]')
    await t.key('Escape')
    await t.until('Escape resumes, with the way to the destination on the minimap', () => sim.playing && /\d+ m|km/.test(document.querySelector('.radar .far').textContent))
    await t.shot('night')
    await t.done()
  },

  async driving() {
    const t = await start('driving'), { page, ev } = t
    await t.down('w')
    await t.until('W accelerates', () => sim.speed > 7)
    await t.until('its engine is heard', () => sim.game.sound.mixer?.mine?.layers.some((l) => l.gain.gain.value > 0.1))
    const yaw = await ev(() => sim.camera.yaw)
    for (let i = 1; i < 8; i++) await page.mouse.move(640 + i * 30, 360)
    assert.ok((await ev(() => sim.camera.yaw)) > yaw + 0.3, 'the mouse turns the camera without a button')
    t.pass('free look')
    await t.until('the camera goes back behind the vehicle', () => Math.abs(Math.atan2(Math.sin(sim.camera.yaw - sim.heading), Math.cos(sim.camera.yaw - sim.heading))) < 0.12)
    await t.up('w')
    await t.down('Space')
    await t.until('the handbrake stops it', () => Math.abs(sim.speed) < 0.5)
    await t.up('Space')
    // Something in the way gives way, and takes the damage.
    await ev(() => { const { x, z } = sim.position, h = sim.heading; window.other = sim.game.motors.add('hatch', '#d1892b', { x: x + Math.sin(h) * 22, z: z - Math.cos(h) * 22, heading: h + 1.4 }); other.owned = true; window.was = { x: other.x, z: other.z } })
    await t.down('w')
    await t.until('a rammed car is shoved, dented and damaged', () => Math.hypot(other.x - was.x, other.z - was.z) > 0.4 && Math.max(...other.dents) > 0.02 && other.hp < other.full)
    await t.up('w')
    assert.equal(await ev(() => sim.stars), 0, 'a bump is no reason to call the police')
    t.pass('a bump is not a crime')
    await t.shot('crash')
    await t.done()
  },

  async walking() {
    const t = await start('walking'), { ev } = t
    await t.key('f')
    await t.until('F gets out', () => sim.mode === 'onfoot')
    const { x, z } = await ev(() => sim.position)
    await t.down('w')
    await t.wait(700)
    await t.down('Shift')
    await t.until('Shift sprints', () => sim.speed > 5.5)
    await t.until('sprinting takes stamina', () => sim.game.foot.stamina < 96)
    await t.key('Space')
    await t.until('Space jumps', () => sim.jumpHeight > 0.3)
    await t.up('Shift')
    await t.up('w')
    const off = await ev(({ x, z }) => { const { position: p, camera } = sim; return Math.abs(Math.atan2(Math.sin(Math.atan2(p.x - x, z - p.z) - camera.yaw), Math.cos(Math.atan2(p.x - x, z - p.z) - camera.yaw))) }, { x, z })
    assert.ok(off < 0.35, `walked ${off.toFixed(2)} rad off where the camera looks`)
    t.pass('W walks where the camera looks')
    // Out of the traffic: the driver has to go.
    await ev(() => {
      const { game } = sim, { others } = game.motors, c = [...others].filter((c) => c.kind !== 'ctb-bus').sort((a, b) => a.speed - b.speed)[0]
      game.foot.place(c.x + Math.cos(c.heading) * 1.7, c.z + Math.sin(c.heading) * 1.7, c.heading)
      game.onMove()
    })
    await t.key('f')
    await t.until('F takes a car, and its driver ends up in the road', () => sim.mode === 'driving' && sim.game.folk.others.some((p) => p.role === 'tuk' || p.role === 'wheel'))
    await t.shot('carjack')
    await t.done()
  },

  async crime() {
    const t = await start('crime'), { page, ev } = t
    await t.key('f')
    await t.until('on foot', () => sim.mode === 'onfoot')
    /** Stand next to a passer-by and look at them. */
    const face = (gap) => ev((gap) => {
      const { game, chase } = sim, { foot, folk } = game
      if (!window.prey) window.prey = [...folk.walkers].filter((w) => w.hp > 0 && w.mood !== 'down' && !game.collision.circle(w.x, w.z + gap, 0.6)).sort((a, b) => Math.hypot(a.x - foot.x, a.z - foot.z) - Math.hypot(b.x - foot.x, b.z - foot.z))[0]
      foot.place(prey.x, prey.z + gap, 0)
      chase.yaw = Math.atan2(prey.x - foot.x, foot.z - prey.z)
      return prey.hp
    }, gap)
    for (let i = 0; i < 12 && (await face(0.95)) > 80; i++) {
      await page.mouse.click(640, 360)
      await t.wait(330)
      if (await ev(() => prey.hp < 80)) break
    }
    assert.ok(await ev(() => prey.hp < 80), 'a punch hurts')
    t.pass('a punch lands')
    assert.equal(await ev(() => sim.stars), 0, 'nobody knows yet')
    await t.until('somebody phones, and that is one star', () => sim.stars === 1, null, 30_000)
    await ev(() => sim.game.police.reset())
    // The gun.
    await t.key('2')
    await t.put({ x: 40, z: 425 }, 0) // the lawn, with nothing in the line of fire
    await ev(() => { const { x, z } = sim.position; window.prey = sim.game.folk.add({ x, z: z - 6, heading: 0 }, 'street', 'stand'); sim.chase.yaw = 0 })
    await page.mouse.down({ button: 'right' })
    await t.wait(450)
    await ev(() => { const { from } = sim.game.sights; sim.chase.yaw = Math.atan2(prey.x - from.x, from.z - prey.z); sim.chase.pitch = Math.atan2(from.y - prey.y - 1.15, Math.hypot(prey.x - from.x, prey.z - from.z)) })
    await t.wait(80)
    await t.shot('aim')
    const { clip, hp } = await ev(() => ({ clip: sim.game.foot.clip, hp: prey.hp }))
    await page.mouse.click(640, 360) // with the other button still down
    await t.wait(300)
    const after = await ev(() => ({ clip: sim.game.foot.clip, hp: prey.hp }))
    assert.ok(after.clip === clip - 1 && after.hp < hp, `one click while aiming, one shot, one hit: ${JSON.stringify({ clip, hp, after })}`)
    t.pass('aim and shoot')
    await page.mouse.up({ button: 'right' })
    // Unseen for long enough, they give up.
    await ev(() => { sim.game.police.reset(); sim.game.police.off = false; sim.game.police.alarm(1, sim.position) })
    await t.put({ x: 1124, z: 1102 })
    await t.until('out of sight, the stars go away', () => sim.stars === 0, null, 45_000)
    await t.done()
  },

  async busted() {
    const t = await start('busted'), { ev } = t
    await t.key('f')
    await ev(() => sim.game.police.alarm(1, sim.position))
    await t.until('a patrol turns up', () => sim.police.length > 0)
    await t.until('and sees the player', () => sim.seen)
    await t.shot('pursuit')
    await t.until('standing still gets one arrested', () => document.querySelector('.banner h2')?.textContent === 'Busted', null, 45_000)
    await t.shot('busted')
    assert.deepEqual(await ev(() => sim.money), { cash: 0, bank: 1500 }, 'the cash is gone, the bank is not')
    await t.until('back outside the police station, unknown to the police', () => !sim.stars && sim.playing && Math.hypot(sim.position.x + 110, sim.position.z + 873) < 60 && !document.documentElement.dataset.over)
    await t.done()
  },

  async wasted() {
    const t = await start('wasted'), { ev } = t
    await t.key('f')
    await ev(() => sim.game.police.alarm(3, sim.position))
    await t.until('at three stars they shoot', () => sim.health < 100, null, 45_000)
    await t.shot('shootout')
    await t.until('until one is wasted', () => document.querySelector('.banner h2')?.textContent === 'Wasted', null, 45_000)
    await t.shot('wasted')
    await t.until('and wakes up healthy at the hospital', () => sim.health === 100 && Math.hypot(sim.position.x - 1006, sim.position.z - 829) < 60)
    await t.done()
  },

  async fares() {
    const t = await start('fares'), { ev } = t
    await t.key('t')
    await t.until('T finds a passenger, with a route there', () => /passenger/.test(sim.objective) && sim.route.length > 1)
    await t.wait(500)
    await t.shot('fares')
    await t.put(await ev(goal))
    await t.until('the passenger walks up and gets in', () => sim.game.jobs.aboard !== null && /^Drive to/.test(sim.objective))
    await t.put(await ev(goal))
    await t.until('and pays at the other end', () => sim.money.cash > 250)
    await t.key('t')
    await t.until('T again stops it', () => sim.job === null)
    await t.done()
  },

  async race() {
    const t = await start('race'), { page, ev } = t
    await t.put(await ev(begin, 'race'))
    await t.until('the start offers the race', () => /race|Run/.test(document.querySelector('.prompt').textContent))
    await t.key('e')
    await t.down('w')
    await t.wait(900)
    assert.ok((await ev(() => sim.speed)) < 0.5, 'nobody jumps the start')
    await t.up('w')
    await t.until('three, two, one', () => /checkpoints/.test(sim.objective))
    await t.shot('race')
    for (let i = 0; i < 14 && (await ev(() => sim.job)); i++) { await t.put(await ev(goal)); await t.wait(150) }
    await t.until('Mission passed, with the money in the bank', () => document.querySelector('.banner h2')?.textContent === 'Mission passed' && sim.money.bank >= 2700)
    await t.shot('passed')
    assert.ok(await page.locator('.banner .pay').isVisible())
    await t.done()
  },

  async order() {
    const t = await start('order'), { ev } = t
    await t.key('f')
    await t.put(await ev(begin, 'order'))
    await t.key('e')
    await t.until('the garage wants a car', () => /^Steal the/.test(sim.objective))
    await t.put(await ev(() => { const c = sim.game.jobs.car; return { x: c.x + Math.cos(c.heading) * 1.6, z: c.z + Math.sin(c.heading) * 1.6 } }))
    await t.key('f')
    await t.until('its alarm brings the police', () => sim.stars === 2 && /Lose the police/.test(sim.objective))
    await ev(() => sim.game.police.reset())
    await t.until('then it goes to the garage', () => /garage/.test(sim.objective))
    await t.put(await ev(goal))
    await t.until('Mission passed', () => document.querySelector('.banner h2')?.textContent === 'Mission passed' && sim.money.bank > 5500 && sim.mode === 'onfoot')
    await t.done()
  },

  async bag() {
    const t = await start('bag'), { ev } = t
    await t.key('f')
    await t.put(await ev(begin, 'bag'))
    await t.key('e')
    await t.until('there is a bag', () => /bag/.test(sim.objective))
    await t.put(await ev(goal))
    await t.until('taking it is a trap', () => sim.stars === 3 && sim.game.foot.bag)
    await t.shot('bag')
    await ev(() => sim.game.police.reset())
    await t.until('then it goes to the lake', () => /boat house/.test(sim.objective))
    await t.put(await ev(goal))
    await t.until('Mission passed', () => document.querySelector('.banner h2')?.textContent === 'Mission passed' && sim.money.bank === 9500)
    await t.done()
  },

  async phone() {
    const t = await start('phone', phone), { page, ev } = t
    const cdp = await page.context().newCDPSession(page), fingers = new Map(), send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...fingers.values()] })
    const press = async (id, selector, dx = 0) => { const b = await page.locator(selector).boundingBox(), at = { x: b.x + b.width / 2, y: b.y + b.height / 2, id }; fingers.set(id, at); await send('touchStart'); if (dx) { fingers.set(id, { ...at, x: at.x + dx }); await send('touchMove') } }
    const lift = async (id) => { fingers.delete(id); await send('touchEnd') }
    await press(1, '[data-do=go]')
    await t.until('Go drives', () => sim.speed > 4)
    const h = await ev(() => sim.heading)
    await press(2, '.stick', 40)
    await t.wait(500)
    assert.ok((await ev(() => sim.heading)) > h + 0.05, 'the stick steers while the other thumb drives')
    t.pass('two thumbs')
    await lift(2)
    await lift(1)
    await press(1, '[data-do=back]')
    await t.until('Brake stops and reverses', () => sim.speed < -0.5)
    await lift(1)
    const yaw = await ev(() => sim.camera.yaw)
    fingers.set(3, { x: 200, y: 420, id: 3 })
    await send('touchStart')
    for (let i = 1; i < 6; i++) { fingers.set(3, { x: 200 + i * 12, y: 420, id: 3 }); await send('touchMove') }
    await lift(3)
    assert.ok(Math.abs((await ev(() => sim.camera.yaw)) - yaw) > 0.1, 'a swipe looks around')
    t.pass('a swipe looks around')
    await page.tap('[data-do=exit]')
    await t.until('Exit gets out', () => sim.mode === 'onfoot')
    await page.tap('[data-do=swap]')
    await page.tap('[data-do=aim]')
    const clip = await ev(() => sim.game.foot.clip)
    await page.tap('[data-do=fire]')
    await t.until('Shoot shoots', (clip) => sim.game.foot.clip < clip, clip)
    await page.tap('[data-do=aim]')
    await ev(() => sim.game.police.alarm(1, sim.position))
    // Nothing may sit on top of anything else, on any common phone or tablet, upright or sideways, driving or walking.
    const parts = ['.radar', '.halt', '.corner', '.vitals', '.boxes', '.stick', '.thumbs.driving button', '.thumbs.walking button', '.words', '.place']
    const clashes = () => ev((parts) => {
      const boxes = parts.flatMap((p) => [...document.querySelectorAll('#hud ' + p)].map((n) => [p, n.getBoundingClientRect()])).filter(([, b]) => b.width && b.height), found = []
      for (const [i, [p, a]] of boxes.entries()) {
        if (a.left < -0.5 || a.top < -0.5 || a.right > innerWidth + 0.5 || a.bottom > innerHeight + 0.5) found.push(`${p} off screen`)
        for (const [q, b] of boxes.slice(i + 1)) if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) found.push(`${p} on ${q}`)
      }
      return found
    }, parts)
    for (const riding of [false, true]) {
      if (riding) {
        await ev(() => sim.game.police.reset())
        await page.tap('[data-do=enter]')
        await t.until('Enter gets back in', () => sim.mode === 'driving')
        await ev(() => sim.game.jobs.begin('fares'))
      }
      for (const [width, height] of [[390, 844], [320, 568], [360, 740], [430, 932], [844, 390], [667, 375], [820, 1180]]) {
        await page.setViewportSize({ width, height })
        await t.wait(220)
        assert.deepEqual(await clashes(), [], `${width} x ${height}, ${riding ? 'driving' : 'on foot'}`)
      }
      t.pass(`seven screen sizes ${riding ? 'driving' : 'on foot'}, nothing overlaps`)
      await page.setViewportSize(phone.viewport)
      await t.wait(200)
      await t.shot(riding ? 'phone-drive' : 'phone-walk')
    }
    await page.tap('.halt')
    await t.until('the pause button pauses', () => !sim.playing)
    await t.done()
  },
}

const queue = args.length ? args : Object.keys(scenes), failures = []
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let scene = queue.shift(); scene; scene = queue.shift()) await scenes[scene]().catch((e) => { failures.push(scene); console.error(`FAIL  ${scene}: ${e.message}`, ...(troubles.get(scene) ?? []).slice(0, 5)) })
}))
await browser.close()
if (failures.length) { console.error(`\nfailed: ${failures.join(', ')}`); process.exit(1) }
console.log('every scene passed without console, page or request errors')
