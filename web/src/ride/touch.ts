/** Thumb controls: a stick for the left hand, buttons for the right, and the rest of the picture turns the camera. */
import { glyphs, svg } from '../ui/icons'
import type { Action } from './input'

export interface Touch { x: number; y: number; pedal: number; sprint: boolean; handbrake: boolean; aim: boolean; fire: boolean; /** Since it was last read. */ tapped: boolean }
const THROW = 44 // pixels of thumb travel to the end of the stick

export function createTouch(canvas: HTMLCanvasElement, root: HTMLElement, look: (dx: number, dy: number) => void, act: (action: Action) => void): Touch {
  root.insertAdjacentHTML('beforeend', `
    <div class="stick" role="img" aria-label="Stick. Slide your left thumb to steer or walk."><i></i></div>
    <div class="thumbs driving"><button type="button" data-do="exit">Exit</button><button type="button" data-do="horn">Horn</button><button type="button" data-do="drift">Drift</button><button type="button" data-do="back">Brake</button><button type="button" data-do="go">Go</button></div>
    <div class="thumbs walking"><button type="button" data-do="jump">Jump</button><button type="button" data-do="enter">Enter</button><button type="button" data-do="swap">Weapon</button><button type="button" data-do="sprint">Run</button><button type="button" data-do="aim">Aim</button><button type="button" data-do="fire"><span>Punch</span><span>Shoot</span></button></div>
    <button class="halt" type="button" aria-label="Pause">${svg(glyphs.pause)}</button>`)
  const state: Touch = { x: 0, y: 0, pedal: 0, sprint: false, handbrake: false, aim: false, fire: false, tapped: false }

  /** Follow fingers that land on `area` until they lift, wherever they slide to. */
  const follow = (area: HTMLElement, { down, move, up }: { down?: (e: PointerEvent) => void; move?: (e: PointerEvent) => void; up?: (id: number) => void }) => {
    const fingers = new Set<number>()
    area.addEventListener('pointerdown', (e) => {
      if (e.button || (area === canvas && e.pointerType !== 'touch')) return
      area.setPointerCapture(e.pointerId)
      fingers.add(e.pointerId)
      down?.(e)
    })
    area.addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) move?.(e) })
    const lift = (id: number) => { if (fingers.delete(id)) up?.(id) }
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) area.addEventListener(end, (e) => lift(e.pointerId))
    addEventListener('blur', () => { for (const id of fingers) lift(id) })
    area.addEventListener('contextmenu', (e) => e.preventDefault()) // a long press is a held button
  }

  const stick = root.querySelector<HTMLElement>('.stick')!
  let thumb = -1, cx = 0, cy = 0
  const lean = (e: PointerEvent) => {
    if (e.pointerId !== thumb) return
    let x = (e.clientX - cx) / THROW, y = (e.clientY - cy) / THROW
    const far = Math.hypot(x, y)
    if (far > 1) { x /= far; y /= far }
    const soft = (v: number) => (Math.abs(v) < 0.12 ? 0 : Math.sign(v) * Math.abs(v) ** 1.3) // gentle near the middle
    state.x = soft(x)
    state.y = -soft(y)
    stick.style.setProperty('--x', x.toFixed(2))
    stick.style.setProperty('--y', y.toFixed(2))
  }
  follow(stick, {
    down(e) {
      const box = stick.getBoundingClientRect()
      thumb = e.pointerId
      cx = box.left + box.width / 2
      cy = box.top + box.height / 2
      lean(e)
    },
    move: lean,
    up(id) {
      if (id !== thumb) return
      state.x = state.y = 0
      stick.style.setProperty('--x', '0')
      stick.style.setProperty('--y', '0')
    },
  })

  const last = new Map<number, [number, number]>()
  follow(canvas, {
    down: (e) => last.set(e.pointerId, [e.clientX, e.clientY]),
    move(e) {
      const [x, y] = last.get(e.pointerId)!
      look(e.clientX - x, e.clientY - y)
      last.set(e.pointerId, [e.clientX, e.clientY])
    },
    up: (id) => last.delete(id),
  })

  const hold: Record<string, (on: boolean) => unknown> = {
    go: (on) => (state.pedal = on ? 1 : 0),
    back: (on) => (state.pedal = on ? -1 : 0), // reverses once stopped, like S
    drift: (on) => (state.handbrake = on),
    sprint: (on) => (state.sprint = on),
    fire(on) { state.fire = on; if (on) state.tapped = true },
    exit: (on) => on && act('interact'),
    enter: (on) => on && act('interact'),
    horn: (on) => on && act('horn'),
    jump: (on) => on && act('jump'),
    swap: (on) => on && act('swap'),
    aim: (on) => on && (state.aim = !state.aim),
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('.thumbs button')) {
    const does = hold[button.dataset.do!]
    follow(button, {
      down() { button.dataset.down = ''; does(true); if (button.dataset.do === 'aim') button.setAttribute('aria-pressed', String(state.aim)) },
      // The thumb that fires can aim as well.
      move(e) { if (button.dataset.do === 'fire' || button.dataset.do === 'aim') look(e.movementX, e.movementY) },
      up() { delete button.dataset.down; does(false) },
    })
  }
  root.querySelector('.halt')!.addEventListener('click', () => act('pause'))
  return state
}
