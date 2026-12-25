import { PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { districtAt } from './places'
import { dressCoast } from './render/Coast'
import { Graphics, levels } from './render/Graphics'
import { AssetRegistry } from './render/AssetRegistry'
import { loadCrowd, loadGarage } from './render/models'
import { Sandbox } from './game/Sandbox'
import { Chase } from './game/Chase'
import { Save } from './game/Save'
import { Collision } from './ride/Collision'
import { createInput, type Action } from './ride/input'
import { furnish } from './street/props'
import { loadScene } from './street/scene'
import { buildFlyovers, Decks } from './street/flyovers'
import { buildLights } from './street/lights'
import { Traffic } from './street/Traffic'
import { plantTrees } from './street/vegetation'
import { EVERYTHING, TileStreamer } from './tiles/TileStreamer'
import type { Manifest } from './tiles/format'
import { CityMap } from './ui/CityMap'
import { createHud } from './ui/Hud'
import { loader } from './ui/Loader'
import { createMenu } from './ui/Menu'
import { createRadar } from './ui/Radar'
import { installHaze } from './world/atmosphere'
import { addHeroes } from './world/heroes'
import { Lighting } from './render/Lighting'
import { createMaterials, Fields } from './world/surfaces'
import { createLibrary } from './world/textures'

const STEP = 1 / 60
const MAX_CATCH_UP = 0.25 // seconds of simulation per frame, so a stall slows time instead of teleporting
const query = new URLSearchParams(location.search)
const TRAILER = query.get('trailer') === '1' // the filmed tour in trailer/, without any controls
const TEST = query.get('test') === '1' // the browser tests: no title screen, nothing saved, and ways to get about
if (TRAILER) document.documentElement.classList.add('trailer')

const overlay = document.querySelector<HTMLElement>('#hud')!
const save = new Save(!TRAILER && !TEST)
let act: (action: Action) => void = () => {}
const hud = createHud(overlay, save.settings, (what) => act(what))
/** Moves the loading bar once this is there. */
const count = async <T>(part: Parameters<typeof loader.part>[0], job: Promise<T>) => {
  const result = await job
  loader.part(part)
  return result
}

async function start() {
  const tilesUrl = new URL('tiles/', document.baseURI).href
  const response = await fetch(`${tilesUrl}manifest.json`)
  // Vite answers unknown paths with index.html, so a missing file shows up as the wrong type, not a 404.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(`Map data did not load (${response.status}).`)
  const manifest = (await response.json()) as Manifest
  loader.part('map')

  installHaze() // patches shader source, so it goes before anything compiles
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  canvas.addEventListener('webglcontextrestored', () => location.reload()) // phones drop the context of a tab in the background; tiles do not keep what it takes to rebuild it
  renderer.info.autoReset = false // the mirror and the main view count as one frame

  const scene = new Scene(),
    assets = new AssetRegistry()
  const [library, street, garage, crowd] = await Promise.all([
    count('surfaces', createLibrary(renderer)),
    count('streets', loadScene(`${tilesUrl}${manifest.scene.file}?v=${manifest.rev}`)),
    loadGarage((share) => loader.part('vehicles', share)),
    loadCrowd((share) => loader.part('people', share)),
    assets.load(scene),
  ])
  const camera = new PerspectiveCamera(60, 1, 0.4, 9000)
  const sky = new Lighting(scene, renderer)
  const graphics = new Graphics(renderer, scene, camera, sky)
  const collision = new Collision()
  const city = new CityMap(street, manifest)
  collision.onWalls = (owner, walls) => city.build(owner, walls)
  const fields = new Fields(manifest)
  renderer.initTexture(fields.texture)
  const { tiles: materials, water } = createMaterials(library, fields)
  const streamer = new TileStreamer(scene, manifest, materials, collision, tilesUrl, fields, renderer, TRAILER ? EVERYTHING : undefined)
  addHeroes(scene, manifest, materials.buildings, collision, assets.replaced)
  dressCoast(scene, street)
  const plants = plantTrees(scene, street, collision)
  const scatters = [...plants.scatters, ...furnish(scene, street, collision)]
  fields.decks = new Decks(street)
  buildFlyovers(scene, street, fields.decks, collision)
  const traffic = new Traffic(street, collision)
  const signals = buildLights(scene, street, collision, traffic.lights)
  scatters.push(...signals.scatters)

  const game = new Sandbox(scene, street, manifest, traffic, fields, collision, garage, crowd, save)
  const paint = (seconds: number, dt: number, ready: boolean) => {
    for (const s of scatters) s.update(camera)
    signals.update()
    plants.time.value = water.material.uniforms.time.value = seconds
    renderer.info.reset()
    graphics.draw(dt, ready, () => water.reflect(renderer, scene, camera, streamer.water))
  }
  if (TRAILER) {
    const { roll } = await import('./trailer/Trailer')
    return roll({ renderer, camera, streamer, sky, graphics, game, paint })
  }
  const { settings } = save
  game.sound.volume = settings.volume
  game.sound.muted = settings.muted
  const level = levels.find((l) => l === settings.quality)
  if (level) graphics.pick(level)

  const chase = new Chase(camera, collision, fields), radar = createRadar(hud.radar, city), { spawn } = manifest
  let waiting = true, playing = false
  game.onMove = () => {
    chase.reset(game.player.heading)
    waiting = true
  }
  const input = createInput(canvas, overlay, { act: (action) => act(action), look: (dx, dy) => chase.look(dx, dy), playing: () => playing, settings })
  const menu = createMenu(game, city, sky, graphics, () => {
    playing = true
    input.lock()
  })
  const pause = (tab?: 'Map') => {
    if (!playing || game.over) return
    playing = false
    input.unlock()
    game.sound.hush()
    save.write()
    menu.open('pause', tab)
  }
  const actions: Record<Action, () => void> = {
    interact: () => game.interact(), use: () => game.use(), horn: () => game.horn(), jump: () => game.jump(), fares: () => game.fares(), reload: () => game.reload(),
    fists: () => game.wield('fists'), pistol: () => game.wield('pistol'), swap: () => game.wield(game.foot.armed ? 'fists' : 'pistol'),
    view: () => chase.next(), map: () => pause('Map'), pause: () => pause(),
  }
  act = (action) => { if (playing) actions[action]() }
  document.addEventListener('visibilitychange', () => { if (document.hidden && !TEST) pause() })
  addEventListener('pagehide', () => save.write())
  game.reset()
  game.teleport(spawn.x, spawn.z, spawn.heading)
  if (TEST && !query.has('title')) menu.close()

  let fixedView: { from: [number, number, number]; to: [number, number, number]; fov: number } | null = null
  const lens = () => (camera.aspect < 1 ? 72 : 60)
  let stale = true // the picture has to be drawn again even though nothing moves
  const resize = () => {
    graphics.resize()
    camera.aspect = canvas.clientWidth / canvas.clientHeight
    camera.fov = fixedView?.fov ?? lens()
    camera.updateProjectionMatrix()
    stale = true
  }
  addEventListener('resize', resize)
  resize()

  let last = performance.now(),
    owed = 0,
    drawn = 0, // finished pictures so far
    revealed = 0 // when the loading screen went
  renderer.setAnimationLoop((now: number) => {
    // the first timestamp can predate `last`: it is when the frame began
    let dt = Math.min(Math.max(0, now - last) / 1000, MAX_CATCH_UP)
    last = now
    if (menu.mode === 'pause' && !stale) return // time stands still, and so may the graphics card
    if (game.over && game.over.time < 2) dt *= 0.4 // the end comes slowly
    const { player } = game
    streamer.update(player.x, player.z)
    if (streamer.covers(player.x, player.z, waiting ? 150 : 0)) {
      if (waiting) hud.loading(null)
      waiting = false
      stale = false
      if (playing) {
        chase.behind = input.behind
        if (input.touch.fire && game.foot.armed) chase.assist(game)
        if ((owed += dt) >= STEP) for (const controls = input.read(!!game.ride); owed >= STEP; owed -= STEP) game.step(STEP, controls, chase.yaw)
      }
    } else {
      if (loader.on) loader.part('city', streamer.loadedCount / (streamer.loadedCount + streamer.pendingCount))
      else hud.loading(districtAt(player.x, player.z))
      waiting = true
    }
    if (fixedView) {
      camera.position.set(...fixedView.from)
      camera.lookAt(...fixedView.to)
    } else if (menu.mode === 'title') {
      // A slow walk round the tuk-tuk while nobody has pressed Play. It starts where assets/poster-*.webp was taken.
      const h = spawn.heading + 2.5 + Math.sin((now - revealed) / 24000) * 0.55
      camera.position.set(player.x + Math.sin(h) * 5.4, player.y + 1.5, player.z - Math.cos(h) * 5.4)
      const aside = Math.min(1.5, Math.max(0, camera.aspect - 1) * 2) // on a wide screen it stands beside the words
      camera.lookAt(player.x - Math.sin(h) * 6 + Math.cos(h) * aside, player.y + 2.5, player.z + Math.cos(h) * 6 + Math.sin(h) * aside)
    } else chase.update(dt, game, lens())
    camera.updateMatrixWorld()
    sky.update(dt, camera.position)
    if (!waiting) game.update(dt, now / 1000, camera, sky.night)
    if (playing) {
      hud.update(dt, game, chase.yaw)
      radar.update(dt, game, chase.yaw)
    }
    paint(now / 1000, dt, !waiting)
    if (!loader.on) return
    revealed = now
    if (!waiting && ++drawn > 3) loader.finish() // the first ones take long
  })

  // Normal play exposes state only. The browser tests position the scene to
  // inspect remote tiles and collisions without adding a travel control.
  const height = () => { const { x, y, z } = game.player; return y + (game.ride ? 0 : fields.height(x, z, y)) + game.air }
  const sim = {
    get mode() { return game.mode },
    get vehicle() { return game.kind },
    get playing() { return playing },
    get money() { return { cash: save.progress.cash, bank: save.progress.bank } },
    get health() { return Math.max(0, Math.round(game.foot.hp)) },
    get stars() { return game.police.stars },
    get seen() { return game.police.seen },
    get police() { return game.police.eyes.map(({ x, z, sees, car }) => ({ x, z, sees, car })) },
    get timeOfDay() { return sky.name },
    get graphicsQuality() { return graphics.quality },
    get loadedGlbs() { return assets.loadedGlbs.slice() },
    get fps() { return graphics.fps },
    get job() { return game.jobs.active },
    get objective() { return game.feed.objective },
    get target() { const t = game.jobs.target ?? game.pin; return t ? { x: t.x, z: t.z } : null },
    get route() { return game.route.map(({ x, z }) => ({ x, z })) },
    get vehicles() { return game.motors.list.map((m) => ({ id: m.id, kind: m.kind, x: m.x, z: m.z, heading: m.heading, pace: m.pace, hp: m.hp, dents: [...m.dents], driver: m.driver?.role ?? null, mine: m === game.ride, wreck: m.wreck })) },
    get people() { return [...game.folk.all()].map(({ id, x, z, role, mood, hp, heading, speed }) => ({ id, x, z, role, mood, hp, heading, speed })) },
    get muted() { return game.sound.muted },
    get jumpHeight() { return game.air },
    get position() { return { x: game.player.x, y: height(), z: game.player.z } },
    get speed() { return game.ride ? game.ride.speed : game.foot.speed },
    get heading() { return game.player.heading },
    get camera() { return { yaw: chase.yaw, pitch: chase.pitch } },
    get collisions() { return game.ride?.collisions ?? 0 },
    get lastHit() { return game.ride?.lastHit ?? null },
    get loadedTiles() { return streamer.loadedCount },
    get pendingTiles() { return streamer.pendingCount },
    get drawCalls() { return renderer.info.render.calls },
    get triangles() { return renderer.info.render.triangles },
    get traffic() { return traffic.positions },
    get pixelRatio() { return graphics.ratio },
  }
  window.sim = !TEST ? sim : Object.defineProperties({
    game,
    chase,
    teleport(x: number, z: number, heading?: number) { game.teleport(x, z, heading) },
    look(from?: [number, number, number], to?: [number, number, number], fov = 60) {
      fixedView = from && to ? { from, to, fov } : null
      resize()
    },
  }, Object.getOwnPropertyDescriptors(sim)) as unknown as typeof sim
}

declare global {
  interface Window {
    /** What is going on, for tests and the curious. With ?test=1 also the game itself, `teleport` and `look`. */
    sim?: { readonly mode: string; readonly playing: boolean }
  }
}

start().catch((error: Error) => {
  console.error(error)
  document.documentElement.classList.remove('trailer') // or nobody would see the message
  loader.fail(error.message)
})
