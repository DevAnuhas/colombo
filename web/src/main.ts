import { PCFShadowMap, PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import { placeNear, placesOf } from './places'
import { dressCoast } from './render/Coast'
import { Graphics } from './render/Graphics'
import { AssetRegistry } from './render/AssetRegistry'
import { loadCrowd, loadGarage } from './render/models'
import { Sandbox } from './game/Sandbox'
import { Chase } from './game/Chase'
import { hud, root as overlay, gameHud } from './game/Hud'
import { Collision, type Obstacle } from './ride/Collision'
import { createInput } from './ride/input'
import { furnish } from './street/props'
import { loadScene } from './street/scene'
import { buildFlyovers, Decks } from './street/flyovers'
import { buildLights } from './street/lights'
import { Traffic } from './street/Traffic'
import { plantTrees } from './street/vegetation'
import { EVERYTHING, TileStreamer } from './tiles/TileStreamer'
import type { Manifest } from './tiles/format'
import { createMinimap } from './ui/Minimap'
import { installHaze } from './world/atmosphere'
import { addHeroes } from './world/heroes'
import { Lighting } from './render/Lighting'
import { createMaterials, Fields } from './world/surfaces'
import { createLibrary } from './world/textures'

const STEP = 1 / 60
const MAX_CATCH_UP = 0.25 // seconds of simulation per frame, so a stall slows time instead of teleporting
const TRAILER = new URLSearchParams(location.search).get('trailer') === '1' // the filmed tour in trailer/, without any controls
if (TRAILER) document.documentElement.classList.add('trailer')

async function start() {
  const tilesUrl = new URL('tiles/', document.baseURI).href
  const response = await fetch(`${tilesUrl}manifest.json`)
  // Vite answers unknown paths with index.html, so a missing file shows up as the wrong type, not a 404.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(`Map data did not load (${response.status}).`)
  const manifest = (await response.json()) as Manifest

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
    createLibrary(renderer),
    loadScene(`${tilesUrl}${manifest.scene.file}?v=${manifest.rev}`),
    loadGarage(),
    loadCrowd(),
    assets.load(scene),
  ])
  const camera = new PerspectiveCamera(60, 1, 0.4, 9000)
  const sky = new Lighting(scene, renderer)
  const graphics = new Graphics(renderer, scene, camera, sky)
  const collision = new Collision()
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

  const game = new Sandbox(scene, street, manifest, traffic, fields, collision, garage, crowd)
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
  const vehicle = game.player,
    chase = new Chase(canvas, camera, collision, fields)
  let waiting = true
  const teleport = (x: number, z: number, heading?: number) => {
    game.teleport(x, z, heading)
    chase.reset(vehicle.heading)
    waiting = true
  }

  const places = placesOf(manifest)
  const respawn = () => {
    game.reset()
    const { x, z, heading } = manifest.spawn
    teleport(x, z, heading)
  }
  const minimap = createMinimap(hud.map, street, manifest, places)
  const readInput = createInput(overlay, respawn)
  const controls = gameHud(game, sky, graphics)
  respawn()

  let fixedView: { from: [number, number, number]; to: [number, number, number]; fov: number } | null = null
  const resize = () => {
    graphics.resize()
    camera.aspect = canvas.clientWidth / canvas.clientHeight
    camera.fov = fixedView?.fov ?? (camera.aspect < 1 ? 74 : 60)
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  let last = performance.now(),
    owed = 0,
    looked = 0
  renderer.setAnimationLoop((now: number) => {
    // the first timestamp can predate `last`: it is when the frame began
    const dt = Math.min(Math.max(0, now - last) / 1000, MAX_CATCH_UP)
    last = now
    streamer.update(vehicle.x, vehicle.z)
    if (streamer.covers(vehicle.x, vehicle.z, waiting ? 150 : 0)) {
      if (waiting) hud.ready()
      waiting = false
      const input = readInput()
      input.sprint ||= controls.sprint
      for (owed += dt; owed >= STEP; owed -= STEP) game.step(STEP, input, chase.yaw)
      if (!game.kind || game.jobs.active || Math.abs(vehicle.speed) > 2) hud.moved()
    } else {
      hud.loading(placeNear(places, vehicle.x, vehicle.z)?.name ?? 'Colombo')
      waiting = true
    }
    if (fixedView) {
      camera.position.set(...fixedView.from)
      camera.lookAt(...fixedView.to)
    } else chase.update(dt, game)
    camera.updateMatrixWorld()
    sky.update(dt, camera.position)
    if (!waiting) game.update(dt, now / 1000, camera, sky.night)
    hud.speed(vehicle.speed)
    controls.update()
    minimap.update(vehicle.x, vehicle.z, vehicle.heading, game.jobs.route, game.police.patrols)
    if ((looked -= dt) < 0) {
      looked = 0.3
      hud.near(placeNear(places, vehicle.x, vehicle.z))
    }
    paint(now / 1000, dt, !waiting)
  })

  // Normal play exposes state only. The browser tests position the scene to
  // inspect remote tiles and collisions without adding a travel control.
  const inspection = new URLSearchParams(location.search).get('test') === '1'
  window.sim = {
    get mode() {
      return game.mode
    },
    get vehicle() {
      return game.kind
    },
    get LKR() {
      return game.jobs.cash
    },
    get wantedStars() {
      return game.police.stars
    },
    get timeOfDay() {
      return sky.name
    },
    get graphicsQuality() {
      return graphics.quality
    },
    get loadedGlbs() {
      return assets.loadedGlbs.slice()
    },
    get fps() {
      return graphics.fps
    },
    get mission() {
      return game.jobs.active
    },
    get waypoint() {
      return game.jobs.target
    },
    get patrols() {
      return game.police.patrols
    },
    get parked() {
      return game.parked.map((c) => ({ ...c }))
    },
    get honking() {
      return game.honking
    },
    get route() {
      return game.jobs.route
    },
    get pedestrians() {
      return game.crowd.walkers.length
    },
    get muted() {
      return game.sound.muted
    },
    get jumpHeight() {
      return game.air
    },
    get position() {
      return { x: vehicle.x, y: vehicle.y + fields.height(vehicle.x, vehicle.z, vehicle.y) + game.air, z: vehicle.z }
    },
    get speed() {
      return vehicle.speed
    },
    get heading() {
      return vehicle.heading
    },
    get collisions() {
      return vehicle.collisions
    },
    get lastHit() {
      return vehicle.lastHit
    },
    get loadedTiles() {
      return streamer.loadedCount
    },
    get pendingTiles() {
      return streamer.pendingCount
    },
    get drawCalls() {
      return renderer.info.render.calls
    },
    get triangles() {
      return renderer.info.render.triangles
    },
    get traffic() {
      return traffic.positions
    },
    get pixelRatio() {
      return graphics.ratio
    },
    ...(inspection && {
      teleport,
      walkers: game.crowd.walkers,
      look(from?: [number, number, number], to?: [number, number, number], fov = 60) {
        fixedView = from && to ? { from, to, fov } : null
        resize()
      },
    }),
  }
}

declare global {
  interface Window {
    sim?: {
      readonly mode: string
      readonly vehicle: string | null
      readonly LKR: number
      readonly wantedStars: number
      readonly timeOfDay: string
      readonly graphicsQuality: string
      readonly loadedGlbs: string[]
      readonly fps: number
      readonly mission: string | null
      readonly waypoint?: { x: number; z: number }
      readonly patrols: { x: number; z: number }[]
      readonly parked: { x: number; z: number; kind: string }[]
      readonly honking: boolean
      readonly route: { x: number; z: number }[]
      readonly pedestrians: number
      readonly muted: boolean
      readonly jumpHeight: number
      readonly position: { x: number; y: number; z: number }
      readonly speed: number
      readonly heading: number
      readonly collisions: number
      readonly lastHit: Obstacle | null
      readonly loadedTiles: number
      readonly pendingTiles: number
      readonly drawCalls: number
      readonly triangles: number
      readonly traffic: { x: number; z: number; speed: number }[]
      readonly pixelRatio: number
      readonly walkers?: readonly { id: number; x: number; z: number; heading: number; speed: number }[]
      teleport?(x: number, z: number, heading?: number): void
      /** Pin the camera for inspection; call with no arguments to return to the chase view. */
      look?(from?: [number, number, number], to?: [number, number, number], fov?: number): void
    }
  }
}

start().catch((error: Error) => {
  console.error(error)
  document.documentElement.classList.remove('trailer') // or nobody would see the message
  hud.fail(error.message)
})
