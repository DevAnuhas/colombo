/** Everything on top of the 3D view except the thumb controls: speed, minimap, hint and data credits. */
import type { Place } from '../places'

export function createHud(root: HTMLElement) {
  root.innerHTML = `
    <div class="speed"><b>0</b> km/h</div>
    <canvas class="map" role="img" aria-label="Map of central Colombo"></canvas>
    <div class="hint" role="status"></div>
    <div class="credit">
      © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>,
      <a href="https://docs.overturemaps.org/attribution/">Overture Maps</a>, Google, Microsoft,
      <a href="./credits.html" target="_blank">models</a>
    </div>`
  const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const speed = get('b'), hint = get('.hint'), map = get<HTMLCanvasElement>('.map')
  let moved = false, busy = '', near: Place | undefined

  const hud = {
    map,
    near(place: Place | undefined) {
      if (place === near) return
      near = place
      map.setAttribute('aria-label', place ? `Map of central Colombo. You are near ${place.name}.` : 'Map of central Colombo')
    },
    speed(metresPerSecond: number) {
      const text = String(Math.round(Math.abs(metresPerSecond) * 3.6))
      if (speed.textContent !== text) speed.textContent = text
    },
    /** Streets are still on their way. */
    loading(name: string) {
      if (busy === name) return
      busy = name
      hint.textContent = `Loading ${name}`
      document.documentElement.classList.add('loading')
      hint.classList.remove('done')
    },
    ready() {
      busy = ''
      document.documentElement.classList.remove('loading')
      hint.innerHTML = '<span class="keys"><kbd>WASD</kbd> Drive <kbd>Space</kbd> Brake <kbd>F</kbd> Exit <kbd>H</kbd> Horn <kbd>T</kbd> Time <kbd>R</kbd> Reset</span><span class="thumbs">Slide to steer · Hold Go to drive</span>'
      hint.classList.toggle('done', moved)
    },
    moved() {
      if (moved) return
      moved = true
      hint.classList.add('done')
    },
    fail(message: string) {
      hint.textContent = message
      hint.classList.remove('done')
      hint.classList.add('error')
    },
  }
  hud.loading('Colombo')
  return hud
}
