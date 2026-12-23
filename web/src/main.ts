import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { placeNear, placesOf } from './places'
import { QUALITY } from './quality'
import { Collision, type Obstacle } from './ride/Collision'
import { createInput } from './ride/input'
import { createTukTuk, type Ground } from './ride/tuktuk'
import { Vehicle } from './ride/Vehicle'
import { furnish } from './street/props'
import { loadScene } from './street/scene'
import { Traffic } from './street/Traffic'
import { plantTrees } from './street/vegetation'
import { TileStreamer } from './tiles/TileStreamer'
import type { Manifest } from './tiles/format'
import { createHud } from './ui/Hud'
import { createMinimap } from './ui/Minimap'
import { installHaze } from './world/atmosphere'
import { addHeroes } from './world/heroes'
import { createSky } from './world/sky'
import { createMaterials, Fields } from './world/surfaces'
import { createLibrary } from './world/textures'

const STEP = 1 / 60
const MAX_CATCH_UP = 0.25 // seconds of simulation per frame, so a stall slows time instead of teleporting
const SLOW_FRAME = 1 / 50

const overlay = document.querySelector<HTMLElement>('#hud')!
const hud = createHud(overlay)

async function start() {
  const tilesUrl = new URL('tiles/', document.baseURI).href
  const response = await fetch(`${tilesUrl}manifest.json`)
  // Vite answers unknown paths with index.html, so a missing file shows up as the wrong type, not a 404.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error(`Map data did not load (${response.status}).`)
  const manifest = (await response.json()) as Manifest

  installHaze() // patches shader source, so it goes before anything compiles
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  canvas.addEventListener('webglcontextrestored', () => location.reload()) // phones drop the context of a tab in the background; tiles do not keep what it takes to rebuild it
  renderer.info.autoReset = false // the mirror and the main view count as one frame

  const [library, street] = await Promise.all([createLibrary(renderer), loadScene(`${tilesUrl}${manifest.scene.file}?v=${manifest.rev}`)])
  const scene = new Scene()
  const camera = new PerspectiveCamera(60, 1, 0.4, 9000)
  const sky = createSky(scene, renderer)
  const collision = new Collision()
  const fields = new Fields(manifest)
  renderer.initTexture(fields.texture)
  const { tiles: materials, water } = createMaterials(library, fields)
  const streamer = new TileStreamer(scene, manifest, materials, collision, tilesUrl, fields, renderer)
  addHeroes(scene, manifest)
  const plants = plantTrees(scene, street, collision)
  const scatters = [...plants.scatters, ...furnish(scene, street, collision)]
  const traffic = new Traffic(scene, street, collision, (x, z) => fields.rise(x, z))

  const { x0, z0, n } = manifest.grid, span = n * manifest.tileSize, edge = 6
  const vehicle = new Vehicle(collision, { x0: x0 + edge, z0: z0 + edge, x1: x0 + span - edge, z1: z0 + span - edge })
  const tuktuk = createTukTuk()
  const ground: Ground = { rise: (x, z) => fields.rise(x, z), height: (x, z) => fields.height(x, z) }
  scene.add(tuktuk.root)

  let yaw = 0 // the camera's heading, which trails the vehicle's
  let reach = 1 // how much of the chase distance is free of walls
  let waiting = true // for the streets around the player; the view stays hidden and nobody drives until they are in
  const teleport = (x: number, z: number, heading?: number) => {
    vehicle.teleport(x, z, heading)
    yaw = vehicle.heading
    reach = 1
    traffic.restart()
    waiting = true
  }

  const places = placesOf(manifest), linked = () => places.find(({ slug }) => location.hash === `#${slug}`)
  let home = linked() ?? places[0]
  const respawn = () => teleport(home.start.x, home.start.z, home.start.heading)
  const jump = (place: typeof home) => {
    home = place
    history.replaceState(null, '', `#${place.slug}`) // the address bar always holds a link to share
    respawn()
  }
  addEventListener('hashchange', () => { const place = linked(); if (place) jump(place) })
  hud.places(places, jump)
  const minimap = createMinimap(hud.map, street, manifest, places)
  const readInput = createInput(overlay, respawn)
  respawn()

  let fixedView: { from: [number, number, number]; to: [number, number, number]; fov: number } | null = null
  let sharpness = Math.min(devicePixelRatio, QUALITY.sharpest)
  const resize = () => {
    renderer.setPixelRatio(sharpness)
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    camera.aspect = canvas.clientWidth / canvas.clientHeight
    camera.fov = fixedView?.fov ?? (camera.aspect < 1 ? 74 : 60)
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  // Trade resolution for frame rate on machines that need it, a step at a time. When a step does not help, something
  // else sets the pace, such as a phone saving power: take it back and leave it at that.
  let time = -3, frames = 0, before = 0, sharper = sharpness, final = false
  const adapt = (dt: number) => {
    if (final || streamer.pendingCount || document.hidden || (time += dt) < 0) return
    frames++
    if (time < 1.5) return
    const mean = time / frames, helped = !before || mean < before * 0.93, slow = mean > SLOW_FRAME && sharpness > QUALITY.coarsest
    time = frames = 0
    if (helped && !slow) return void (before = 0)
    final = !helped
    before = mean
    ;[sharpness, sharper] = [helped ? Math.max(QUALITY.coarsest, sharpness - 0.25) : sharper, sharpness]
    time = -1
    resize()
  }

  const target = new Vector3()
  /** Trail behind the vehicle, farther back on an upright phone, where the thumb controls cover the lower part. */
  const chase = (dt: number) => {
    if (fixedView) {
      camera.position.set(...fixedView.from)
      camera.lookAt(...fixedView.to)
      return
    }
    yaw += Math.atan2(Math.sin(vehicle.heading - yaw), Math.cos(vehicle.heading - yaw)) * Math.min(1, dt * 4)
    const distance = (camera.aspect < 1 ? 8.4 : 6.4) + Math.abs(vehicle.speed) * 0.12
    const bx = -Math.sin(yaw) * distance, bz = Math.cos(yaw) * distance
    const free = Math.max(0.3, collision.clear(vehicle.x, vehicle.z, vehicle.x + bx, vehicle.z + bz) - 0.08)
    reach = free < reach ? free : reach + (free - reach) * Math.min(1, dt * 3)
    const here = ground.rise(vehicle.x, vehicle.z)
    camera.position.set(vehicle.x + bx * reach, here + 2.6 + (1 - reach) * 1.2, vehicle.z + bz * reach)
    target.set(vehicle.x + Math.sin(yaw) * 5, 0, vehicle.z - Math.cos(yaw) * 5)
    camera.lookAt(target.setY(1.75 + (here + ground.rise(target.x, target.z)) / 2))
  }

  let last = performance.now(), owed = 0, looked = 0
  renderer.setAnimationLoop((now: number) => { // the first timestamp can predate `last`: it is when the frame began
    const dt = Math.min(Math.max(0, now - last) / 1000, MAX_CATCH_UP)
    last = now
    streamer.update(vehicle.x, vehicle.z)
    if (streamer.covers(vehicle.x, vehicle.z, waiting ? 150 : 0)) {
      if (waiting) hud.ready()
      waiting = false
      const input = readInput()
      for (owed += dt; owed >= STEP; owed -= STEP) vehicle.step(STEP, input)
      if (Math.abs(vehicle.speed) > 2) hud.moved()
    } else {
      hud.loading(placeNear(places, vehicle.x, vehicle.z)?.name ?? 'Colombo')
      waiting = true
    }
    tuktuk.pose(vehicle, ground, dt)
    chase(dt)
    camera.updateMatrixWorld()
    traffic.update(dt, vehicle, camera)
    for (const s of scatters) s.update(camera)
    sky.follow(camera.position)
    plants.time.value = water.material.uniforms.time.value = now / 1000
    hud.speed(vehicle.speed)
    minimap.update(vehicle.x, vehicle.z, vehicle.heading)
    if ((looked -= dt) < 0) { looked = 0.3; hud.near(placeNear(places, vehicle.x, vehicle.z)) }
    renderer.info.reset()
    water.reflect(renderer, scene, camera, streamer.water)
    renderer.render(scene, camera)
    adapt(dt)
  })

  if (new URLSearchParams(location.search).get('test') === '1') {
    window.sim = {
      get position() { return { x: vehicle.x, y: ground.rise(vehicle.x, vehicle.z) + ground.height(vehicle.x, vehicle.z), z: vehicle.z } },
      get speed() { return vehicle.speed },
      get heading() { return vehicle.heading },
      get collisions() { return vehicle.collisions },
      get lastHit() { return vehicle.lastHit },
      get loadedTiles() { return streamer.loadedCount },
      get pendingTiles() { return streamer.pendingCount },
      get drawCalls() { return renderer.info.render.calls },
      get triangles() { return renderer.info.render.triangles },
      get traffic() { return traffic.positions },
      get pixelRatio() { return sharpness },
      teleport,
      look(from, to, fov = 60) { fixedView = from && to ? { from, to, fov } : null; resize() },
    }
  }
}

declare global {
  interface Window {
    /** Debug handle, present only with ?test=1. */
    sim?: {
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
      teleport(x: number, z: number, heading?: number): void
      /** Pin the camera for inspection; call with no arguments to return to the chase view. */
      look(from?: [number, number, number], to?: [number, number, number], fov?: number): void
    }
  }
}

start().catch((error: Error) => {
  console.error(error)
  hud.fail(error.message)
})
