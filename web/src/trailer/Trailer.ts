/**
 * ?trailer=1: a 16 second film of the city. Everything moves in fixed steps of 1/60 s, never by how long a frame took to
 * draw, so stepping through it gives the same pictures every time, to the last bit.
 */
import { MathUtils, Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three'
import type { Sandbox } from '../game/Sandbox'
import type { Graphics } from '../render/Graphics'
import type { Lighting } from '../render/Lighting'
import type { TileStreamer } from '../tiles/TileStreamer'
import { LEAD, shots, type Shot } from './shots'

const RATE = 60
const FOLLOW = 9 // per second: how firmly the camera is held to its path; softer than the path's own corners
const SHADOW_MAP = 4096
const SUPERSAMPLE = 2 // pixels drawn per pixel filmed, each way

interface Stage {
  renderer: WebGLRenderer
  camera: PerspectiveCamera
  streamer: TileStreamer
  sky: Lighting
  graphics: Graphics
  game: Sandbox
  paint: (seconds: number, dt: number, ready: boolean) => void
}

declare global {
  interface Window {
    /** Set once every tile, landmark and shader is in place. */
    __trailerReady?: boolean
    /** Draw one frame. The first call stops the live playback. */
    __stepTrailer?: (frame: number, fps?: number) => void
  }
}

export async function roll({ renderer, camera, streamer, sky, graphics, game, paint }: Stage) {
  // First step of every shot, and of the end.
  const cuts = shots.reduce((at, { seconds }) => [...at, at.at(-1)! + seconds * RATE], [0])
  const end = cuts.at(-1)!
  const eye = new Vector3(),
    gaze = new Vector3(),
    to = new Vector3()
  let shot: Shot | undefined,
    step = 0,
    from = 0,
    extras: ReturnType<Sandbox['motors']['add']>[] = []

  const resize = () => {
    graphics.resize()
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }

  /** Put everybody and the camera where they are at `step`, `pull` of the way from where the camera was. */
  const place = (pull: number) => {
    const { ride, eye: path, gaze: aim, seconds, fov } = shot!,
      t = (step - from) / RATE,
      u = MathUtils.clamp((t + LEAD) / (seconds + LEAD), 0, 1)
    Object.assign(game.player, ride(t))
    extras.forEach((car, i) => Object.assign(car, shot!.extras[i].pose(t)))
    eye.lerp(path.getPoint(u, to), pull)
    gaze.lerp(aim.getPoint(u, to), pull)
    camera.position.copy(eye)
    camera.lookAt(gaze)
    camera.fov = MathUtils.lerp(...fov, MathUtils.smoothstep(t, 0, seconds))
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  const cut = (next: Shot, start: number) => {
    shot = next
    from = start
    step = start - LEAD * RATE
    const { x, z, heading } = shot.ride(-LEAD)
    game.teleport(x, z, heading, shot.seed)
    extras = shot.extras.map(({ kind, color, pose }, i) => {
      const at = pose(-LEAD), motor = game.motors.add(kind, color, at)
      if (at.speed > 0.3) motor.driver = { id: 500 + i, as: 500 + i, role: kind === 'tuktuk' ? 'tuk' : 'wheel' }
      return motor
    })
    sky.reach(shot.shadows, SHADOW_MAP)
    place(1)
  }

  /** Bring the world to a step, from the start of its shot if that is behind us or somewhere else. */
  const seek = (target: number) => {
    const i = Math.max(0, cuts.findLastIndex((c) => c <= target && c < end)),
      again = shot !== shots[i] || step > target,
      jump = again || target - step > 2
    if (again) cut(shots[i], cuts[i])
    while (step < target) {
      step++
      place(1 - Math.exp(-FOLLOW / RATE))
      sky.update(0, camera.position) // no time passes: it stays golden hour however long the film loops
      game.update(1 / RATE, step / RATE, camera, sky.night)
    }
    // The mirror borrows the shadows of the frame before. After a jump those belong somewhere else, so draw them first.
    if (jump) paint(step / RATE, 1 / RATE, true)
    paint(step / RATE, 1 / RATE, true)
  }

  game.sound.muted = true
  sky.next() // golden hour, at once
  sky.update(10, camera.position)
  addEventListener('resize', resize)
  resize()

  const spawn = shots[0].ride(0)
  await new Promise<void>((done) => renderer.setAnimationLoop(() => {
    streamer.update(spawn.x, spawn.z)
    if (streamer.settled) done()
  }))
  graphics.pin(Math.min(devicePixelRatio, 1.5))
  for (const c of cuts.slice(0, -1).toReversed()) seek(c) // compiles every shader and fills the graphics card before it matters
  document.documentElement.classList.remove('loading')

  let began: number | undefined
  renderer.setAnimationLoop((now: number) => {
    began ??= now
    seek(Math.floor(((now - began) / 1000) * RATE) % end)
  })
  window.__stepTrailer = (frame, fps = RATE) => {
    if (began !== Infinity) {
      began = Infinity
      renderer.setAnimationLoop(null)
      graphics.pin(SUPERSAMPLE)
      shot = undefined // pinning takes the shadows back to street range; the next cut sets them again
    }
    seek(Math.min(end - 1, Math.round((frame / fps) * RATE)))
  }
  window.__trailerReady = true
}
