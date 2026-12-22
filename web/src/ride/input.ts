import type { Controls } from './Vehicle'

const KEYS: Record<string, 'up' | 'down' | 'left' | 'right' | 'brake'> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'brake',
}

/** Keyboard state as driving controls. `onReset` fires on R. */
export function createInput(onReset: () => void) {
  const held = new Set<string>()
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.code === 'KeyR' && !e.repeat) onReset()
    if (!KEYS[e.code]) return
    e.preventDefault()
    held.add(KEYS[e.code])
  })
  addEventListener('keyup', (e) => held.delete(KEYS[e.code]))
  addEventListener('blur', () => held.clear())
  const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus))
  return (): Controls => ({ throttle: axis('up', 'down'), steer: axis('right', 'left'), brake: held.has('brake') })
}
