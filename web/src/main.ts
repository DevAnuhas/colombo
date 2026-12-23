import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { Collision, type Obstacle } from './ride/Collision'
import { createInput } from './ride/input'
import { createTukTuk } from './ride/tuktuk'
import { Vehicle } from './ride/Vehicle'
import { furnish } from './street/props'
import { loadScene } from './street/scene'
import { Traffic } from './street/Traffic'
import { plantTrees } from './street/vegetation'
import { TileStreamer } from './tiles/TileStreamer'
import type { Manifest } from './tiles/format'
import { createHud } from './ui/Hud'
import { installHaze } from './world/atmosphere'
import { addHeroes } from './world/heroes'
import { createSky } from './world/sky'
import { createMaterials, Fields } from './world/surfaces'
import { createLibrary } from './world/textures'

const STEP = 1 / 60
const MAX_CATCH_UP = 0.25 // seconds of simulation per frame, so a stall slows time instead of teleporting
const SHARPEST = 2 // device pixels per CSS pixel; steps down when the GPU cannot keep up
const SLOW_FRAME = 1 / 50

const hud = createHud(document.querySelector<HTMLElement>('#hud')!)

async function start() {
  const tilesUrl = new URL('tiles/', document.baseURI).href
  const response = await fetch(`${tilesUrl}manifest.json`)
  // Vite answers unknown paths with index.html, so a missing build shows up as the wrong type, not a 404.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('No tiles found. Run "pnpm tiles" first.')
  const manifest = (await response.json()) as Manifest

  installHaze() // patches shader source, so it goes before anything compiles
  const canvas = document.querySelector<HTMLCanvasElement>('#view')!
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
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
  const traffic = new Traffic(scene, street, collision)

  const { x0, z0, n } = manifest.grid, span = n * manifest.tileSize, edge = 6
  const vehicle = new Vehicle(collision, { x0: x0 + edge, z0: z0 + edge, x1: x0 + span - edge, z1: z0 + span - edge })
  const tuktuk = createTukTuk()
  const ground = (x: number, z: number) => fields.height(x, z)
  scene.add(tuktuk.root)

  let yaw = 0 // the camera's heading, which trails the vehicle's
  let reach = 1 // how much of the chase distance is free of walls
  const teleport = (x: number, z: number, heading?: number) => {
    vehicle.teleport(x, z, heading)
    yaw = vehicle.heading
    reach = 1
  }
  const respawn = () => teleport(manifest.spawn.x, manifest.spawn.z, manifest.spawn.heading)
  const readInput = createInput(respawn)
  respawn()

  let fixedView: { from: [number, number, number]; to: [number, number, number]; fov: number } | null = null
  let sharpness = Math.min(devicePixelRatio, SHARPEST)
  const resize = () => {
    renderer.setPixelRatio(sharpness)
    renderer.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.fov = fixedView?.fov ?? (camera.aspect < 1 ? 74 : 60)
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  // Trade resolution for frame rate on machines that need it, a step at a time and never back up.
  let slow = 0, settled = 0
  const adapt = (dt: number) => {
    if (streamer.pendingCount || (settled += dt) < 3 || document.hidden) return
    slow = dt > SLOW_FRAME ? slow + dt : Math.max(0, slow - dt)
    if (slow < 1.5 || sharpness <= 1) return
    sharpness = Math.max(1, sharpness - 0.25)
    slow = settled = 0
    resize()
  }

  const target = new Vector3()
  const chase = (dt: number) => {
    if (fixedView) {
      camera.position.set(...fixedView.from)
      camera.lookAt(...fixedView.to)
      return
    }
    yaw += Math.atan2(Math.sin(vehicle.heading - yaw), Math.cos(vehicle.heading - yaw)) * Math.min(1, dt * 4)
    const distance = 6.4 + Math.abs(vehicle.speed) * 0.12
    const bx = -Math.sin(yaw) * distance, bz = Math.cos(yaw) * distance
    const free = Math.max(0.3, collision.clear(vehicle.x, vehicle.z, vehicle.x + bx, vehicle.z + bz) - 0.08)
    reach = free < reach ? free : reach + (free - reach) * Math.min(1, dt * 3)
    camera.position.set(vehicle.x + bx * reach, 2.6 + (1 - reach) * 1.2, vehicle.z + bz * reach)
    camera.lookAt(target.set(vehicle.x + Math.sin(yaw) * 5, 1.75, vehicle.z - Math.cos(yaw) * 5))
  }

  let last = performance.now(), owed = 0, ready = false
  renderer.setAnimationLoop((now: number) => {
    const frame = (now - last) / 1000, dt = Math.min(frame, MAX_CATCH_UP)
    last = now
    streamer.update(vehicle.x, vehicle.z)
    if (streamer.covers(vehicle.x, vehicle.z)) {
      if (!ready) { ready = true; hud.ready() }
      const input = readInput()
      for (owed += dt; owed >= STEP; owed -= STEP) vehicle.step(STEP, input)
      if (Math.abs(vehicle.speed) > 2) hud.moved()
    }
    tuktuk.pose(vehicle, ground, dt)
    chase(dt)
    camera.updateMatrixWorld()
    traffic.update(dt, vehicle, camera)
    for (const s of scatters) s.update(camera)
    sky.follow(camera.position)
    plants.time.value = water.material.uniforms.time.value = now / 1000
    hud.speed(vehicle.speed)
    renderer.info.reset()
    water.reflect(renderer, scene, camera, streamer.water)
    renderer.render(scene, camera)
    adapt(frame)
  })

  if (new URLSearchParams(location.search).get('test') === '1') {
    window.sim = {
      get position() { return { x: vehicle.x, y: 0, z: vehicle.z } },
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
