import { createTouch } from './touch'
import type { Controls } from './Vehicle'

const KEYS: Record<string, 'up' | 'down' | 'left' | 'right' | 'brake'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'brake',
}

// Phones and tablets start with the thumb controls. After that whatever was used last decides, for laptops with a touch
// screen and tablets with a keyboard.
const thumbs = (on: boolean) => document.documentElement.classList.toggle('touch', on)
thumbs(matchMedia('(pointer: coarse)').matches)

/** Keyboard and thumbs as driving controls. `onReset` fires on R and on the restart button. */
export function createInput(root: HTMLElement, onReset: () => void) {
  const held = new Set<string>(), touch = createTouch(root, onReset)
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') thumbs(true) }, { capture: true })

  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.code === 'KeyR' && !e.repeat) onReset()
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') held.add('sprint')
    if (!KEYS[e.code]) return
    e.preventDefault()
    held.add(KEYS[e.code])
    thumbs(false)
  })
  addEventListener('keyup', (e) => held.delete(e.code.startsWith('Shift') ? 'sprint' : KEYS[e.code]))
  addEventListener('blur', () => held.clear())
  const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus))
  return (): Controls & { sprint:boolean } => ({ sprint:held.has('sprint'), throttle: axis('up', 'down') || touch.throttle, steer: axis('right', 'left') || touch.steer, brake: held.has('brake') })
}
