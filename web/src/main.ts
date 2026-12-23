import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { Collision } from './ride/Collision'
import { createInput } from './ride/input'
import { createTukTuk } from './ride/tuktuk'
import { Vehicle } from './ride/Vehicle'
import { TileStreamer } from './tiles/TileStreamer'
import type { Manifest } from './tiles/format'
import { createHud } from './ui/Hud'
import { createMaterials } from './world/materials'
import { createSky } from './world/sky'
import { waterMaterial } from './world/water'

const STEP = 1 / 60
const MAX_CATCH_UP = 0.25 // seconds of simulation per frame, so a stall slows time instead of teleporting

const hud = createHud(document.querySelector<HTMLElement>('#hud')!)

async function start() {
  const tilesUrl = new URL('tiles/', document.baseURI).href
  const response = await fetch(`${tilesUrl}manifest.json`)
  // Vite answers unknown paths with index.html, so a missing build shows up as the wrong type, not a 404.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('No tiles found. Run "pnpm tiles" first.')
  const manifest = (await response.json()) as Manifest

  const canvas = document.querySelector<HTMLCanvasElement>('#view')!
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap

  const scene = new Scene()
  const camera = new PerspectiveCamera(60, 1, 0.4, 9000)
  const sky = createSky(scene)
  const collision = new Collision()
  const streamer = new TileStreamer(scene, manifest, createMaterials(), collision, tilesUrl)

  const { x0, z0, n } = manifest.grid, span = n * manifest.tileSize, edge = 6
  const vehicle = new Vehicle(collision, { x0: x0 + edge, z0: z0 + edge, x1: x0 + span - edge, z1: z0 + span - edge })
  const tuktuk = createTukTuk()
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

  const resize = () => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(innerWidth, innerHeight, false)
    camera.aspect = innerWidth / innerHeight
    camera.fov = camera.aspect < 1 ? 74 : 60
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()

  const target = new Vector3()
  let fixedView: { from: [number, number, number]; to: [number, number, number] } | null = null
  const chase = (dt: number) => {
    if (fixedView) {
      camera.position.set(...fixedView.from)
      camera.lookAt(...fixedView.to)
      return
    }
    yaw += Math.atan2(Math.sin(vehicle.heading - yaw), Math.cos(vehicle.heading - yaw)) * Math.min(1, dt * 4)
    const distance = 7.2 + Math.abs(vehicle.speed) * 0.12
    const bx = -Math.sin(yaw) * distance, bz = Math.cos(yaw) * distance
    const free = Math.max(0.3, collision.clear(vehicle.x, vehicle.z, vehicle.x + bx, vehicle.z + bz) - 0.08)
    reach = free < reach ? free : reach + (free - reach) * Math.min(1, dt * 3)
    camera.position.set(vehicle.x + bx * reach, 2.9 + (1 - reach) * 1.2, vehicle.z + bz * reach)
    camera.lookAt(target.set(vehicle.x + Math.sin(yaw) * 5, 1.7, vehicle.z - Math.cos(yaw) * 5))
  }

  let last = performance.now(), owed = 0, ready = false
  renderer.setAnimationLoop((now: number) => {
    const dt = Math.min((now - last) / 1000, MAX_CATCH_UP)
    last = now
    streamer.update(vehicle.x, vehicle.z)
    if (streamer.covers(vehicle.x, vehicle.z)) {
      if (!ready) { ready = true; hud.ready() }
      const input = readInput()
      for (owed += dt; owed >= STEP; owed -= STEP) vehicle.step(STEP, input)
      if (Math.abs(vehicle.speed) > 2) hud.moved()
    }
    tuktuk.pose(vehicle.x, vehicle.z, vehicle.heading, vehicle.speed, vehicle.steer, dt)
    chase(dt)
    sky.follow(camera.position, vehicle.x, vehicle.z)
    waterMaterial.uniforms.time.value = now / 1000
    hud.speed(vehicle.speed)
    renderer.render(scene, camera)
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
      teleport,
      look(from, to) { fixedView = from && to ? { from, to } : null },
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
      readonly lastHit: 'building' | 'water' | null
      readonly loadedTiles: number
      readonly pendingTiles: number
      readonly drawCalls: number
      readonly triangles: number
      teleport(x: number, z: number, heading?: number): void
      /** Pin the camera for inspection; call with no arguments to return to the chase view. */
      look(from?: [number, number, number], to?: [number, number, number]): void
    }
  }
}

start().catch((error: Error) => {
  console.error(error)
  hud.fail(error.message)
})
