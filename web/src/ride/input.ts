import type { Input } from '../game/Player'
import { createTouch, type Touch } from './touch'

type Hold = 'up' | 'down' | 'left' | 'right' | 'brake' | 'sprint' | 'fire' | 'aim' | 'behind'
const KEYS: Record<string, Hold> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'brake', ShiftLeft: 'sprint', ShiftRight: 'sprint', KeyC: 'behind',
}
/** What a key does once. */
export type Action = 'interact' | 'use' | 'horn' | 'jump' | 'fares' | 'fists' | 'pistol' | 'swap' | 'reload' | 'map' | 'pause' | 'view'
const TAPS: Record<string, Action> = {
  KeyF: 'interact', KeyE: 'use', KeyH: 'horn', Space: 'jump', KeyT: 'fares', Digit1: 'fists', Digit2: 'pistol', Tab: 'swap', KeyQ: 'swap', KeyR: 'reload', KeyM: 'map', KeyP: 'pause', Escape: 'pause', KeyV: 'view',
}
const TURN = 0.0021 // radians for a pixel of mouse

// Phones and tablets start with the thumb controls. After that whatever was used last decides, for laptops with a touch
// screen and tablets with a keyboard.
const thumbs = (on: boolean) => document.documentElement.classList.toggle('touch', on)
thumbs(matchMedia('(pointer: coarse)').matches)

interface Hooks {
  act: (action: Action) => void
  look: (dx: number, dy: number) => void
  /** Keys and mouse only count while somebody plays. */
  playing: () => boolean
  settings: { look: number; invert: boolean }
}

/** Keyboard, mouse and thumbs. The mouse is locked to the picture, so that looking around never runs out of table. */
export function createInput(canvas: HTMLCanvasElement, root: HTMLElement, { act, look, playing, settings }: Hooks) {
  const held = new Set<Hold>(), turn = (dx: number, dy: number, by = TURN) => look(dx * by * settings.look, dy * by * settings.look * (settings.invert ? -1 : 1))
  const touch: Touch = createTouch(canvas, root, (dx, dy) => turn(dx, dy, 0.0052), act)
  let refused = false, letGo = false, clicked = false
  const locked = () => document.pointerLockElement === canvas
  const lock = () => {
    if (locked() || matchMedia('(pointer: coarse)').matches || !canvas.requestPointerLock) return
    letGo = false
    // Browsers refuse for a moment after Escape. The mouse still turns the camera then, and the next click tries again.
    Promise.resolve(canvas.requestPointerLock()).then(() => (refused = false), () => (refused = true))
  }
  const unlock = () => {
    held.clear()
    letGo = true
    if (locked()) document.exitPointerLock()
  }
  document.addEventListener('pointerlockchange', () => {
    if (!locked() && !letGo && playing()) act('pause')
    if (!locked()) for (const button of ['fire', 'aim'] as const) held.delete(button)
  })

  let tapped = -Infinity
  for (const type of ['pointerdown', 'pointerup'] as const) addEventListener(type, (e) => {
    if (e.pointerType !== 'touch') return
    tapped = e.timeStamp
    thumbs(true)
  }, { capture: true })
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !playing()) return
    const key = KEYS[e.code], tap = TAPS[e.code]
    if (!key && !tap) return
    e.preventDefault()
    thumbs(false)
    if (key) held.add(key)
    if (tap && !e.repeat) act(tap)
  })
  addEventListener('keyup', (e) => { if (KEYS[e.code]) held.delete(KEYS[e.code]) })
  addEventListener('blur', () => held.clear())
  canvas.addEventListener('contextmenu', (e) => e.preventDefault())
  // Not pointerdown: that only comes for the first button, and shooting while aiming is the second.
  canvas.addEventListener('mousedown', (e) => {
    if (e.timeStamp - tapped < 800 || !playing()) return // browsers turn a tap into a click as well
    thumbs(false)
    if (!locked()) {
      const first = !refused
      lock()
      if (first) return // that click was only to get hold of the mouse
    }
    if (e.button === 0) { held.add('fire'); clicked = true }
    if (e.button === 2) held.add('aim')
  })
  addEventListener('mouseup', (e) => {
    if (e.button === 0) held.delete('fire')
    if (e.button === 2) held.delete('aim')
  })
  addEventListener('mousemove', (e) => { if (playing() && (locked() || e.target === canvas)) turn(e.movementX, e.movementY) })
  let rolled = 0
  addEventListener('wheel', (e) => {
    if (!playing() || Math.abs(e.deltaY) < 8 || e.timeStamp - rolled < 260) return // one turn of the wheel sends many of these
    rolled = e.timeStamp
    act('swap')
  }, { passive: true })

  const axis = (plus: Hold, minus: Hold) => Number(held.has(plus)) - Number(held.has(minus))
  return {
    lock,
    unlock,
    touch,
    get behind() { return held.has('behind') },
    /** Once for every frame that moves the game on: a click shorter than that must not get lost. */
    read(driving: boolean): Input {
      const fire = held.has('fire') || clicked || touch.fire || touch.tapped
      clicked = touch.tapped = false
      return {
        sprint: held.has('sprint') || touch.sprint,
        throttle: axis('up', 'down') || (driving ? touch.pedal : touch.y),
        steer: axis('right', 'left') || touch.x,
        brake: held.has('brake') || touch.handbrake,
        aim: held.has('aim') || touch.aim,
        fire,
      }
    },
  }
}
