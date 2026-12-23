/** Thumb controls: an analog steering pad for the left hand, pedals and restart for the right. */
import type { Controls } from './Vehicle'

const LOCK = 46 // pixels of thumb travel to full steering
const DRIFT = 22 // how far from the middle of the pad a thumb may land and still count as straight ahead
const arrow = (d: string) => `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`

export function createTouch(root: HTMLElement, onReset: () => void): Controls {
  root.insertAdjacentHTML('beforeend', `
    <div class="pad" role="img" aria-label="Steering pad. Slide your left thumb to steer.">${arrow('M15 5l-7 7 7 7')}<i></i>${arrow('M9 5l7 7-7 7')}</div>
    <button class="restart" type="button">Restart</button>
    <div class="pedals"><button type="button" data-pedal="brake">Brake</button><button type="button" data-pedal="go">Go</button></div>`)
  const state: Controls = { throttle: 0, steer: 0, brake: false }
  const pad = root.querySelector<HTMLElement>('.pad')!, pedals = root.querySelector<HTMLElement>('.pedals')!, buttons = [...pedals.querySelectorAll('button')]

  /** Follow every finger that lands on `area` until it lifts, wherever it slides to. */
  const follow = (area: HTMLElement, down: (e: PointerEvent) => void, move: (e: PointerEvent) => void, up: (id: number) => void) => {
    const fingers = new Set<number>()
    area.addEventListener('pointerdown', (e) => {
      if (e.button) return
      area.setPointerCapture(e.pointerId)
      fingers.add(e.pointerId)
      down(e)
      move(e)
    })
    area.addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) move(e) })
    const lift = (id: number) => { if (fingers.delete(id)) up(id) }
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) area.addEventListener(end, (e) => lift(e.pointerId))
    addEventListener('blur', () => { for (const id of fingers) lift(id) })
    area.addEventListener('contextmenu', (e) => e.preventDefault()) // a long press is a held pedal
  }

  let centre = 0, thumb = -1
  follow(pad, (e) => {
    const box = pad.getBoundingClientRect(), middle = box.left + box.width / 2
    centre = Math.max(middle - DRIFT, Math.min(middle + DRIFT, e.clientX))
    thumb = e.pointerId
  }, (e) => {
    if (e.pointerId !== thumb) return
    const slide = Math.max(-1, Math.min(1, (e.clientX - centre) / LOCK))
    state.steer = Math.sign(slide) * Math.abs(slide) ** 1.4 // gentle near the middle
    pad.style.setProperty('--slide', slide.toFixed(2))
  }, (id) => {
    if (id !== thumb) return
    state.steer = 0
    pad.style.setProperty('--slide', '0')
  })

  /** Which pedal each finger is on. A thumb can roll from one to the other without lifting. */
  const pressed = new Map<number, string>()
  const press = () => {
    const down = new Set(pressed.values())
    for (const b of buttons) b.toggleAttribute('data-down', down.has(b.dataset.pedal!))
    state.throttle = down.has('brake') && !root.classList.contains('on-foot') ? -1 : down.has('go') ? 1 : 0 // the brake pedal reverses once stopped, like S
  }
  follow(pedals, () => {}, (e) => {
    const off = (b: HTMLElement) => { const box = b.getBoundingClientRect(); return Math.hypot(e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2) - box.width / 2 }
    pressed.set(e.pointerId, buttons.reduce((a, b) => (off(b) < off(a) ? b : a)).dataset.pedal!)
    press()
  }, (id) => { pressed.delete(id); press() })

  root.querySelector('.restart')!.addEventListener('click', onReset)
  return state
}
