/** Everything on top of the 3D view except the thumb controls: landmark links, speed, minimap, hint and data credits. */
import type { Place } from '../places'

export function createHud(root: HTMLElement) {
  root.innerHTML = `
    <nav class="places" aria-label="Jump to a landmark"></nav>
    <div class="speed"><b>0</b> km/h</div>
    <canvas class="map" role="img" aria-label="Map of central Colombo" hidden></canvas>
    <div class="hint" role="status"></div>
    <div class="credit">
      © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>,
      <a href="https://docs.overturemaps.org/attribution/">Overture Maps</a>, Google, Microsoft
    </div>`
  const get = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const speed = get('b'), hint = get('.hint'), nav = get('.places'), map = get<HTMLCanvasElement>('.map')
  const links = new Map<Place, HTMLAnchorElement>()
  let moved = false, busy = '', near: Place | undefined

  const hud = {
    map,
    /** Real links, so a landmark can be opened in a new tab or shared. A plain click jumps without leaving the page. */
    places(places: Place[], jump: (place: Place) => void) {
      for (const place of places) {
        const link = document.createElement('a'), more = document.createElement('span')
        link.href = `#${place.slug}`
        link.textContent = place.name
        if (place.sight) {
          more.textContent = ` / ${place.sight}`
          link.append(more)
          link.setAttribute('aria-label', `${place.name} / ${place.sight}`)
        }
        link.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return
          e.preventDefault()
          jump(place)
        })
        links.set(place, link)
        nav.append(link)
      }
      map.hidden = false
    },
    /** Mark the landmark the player is at. */
    near(place: Place | undefined) {
      if (place === near) return
      if (near) links.get(near)!.removeAttribute('aria-current')
      near = place
      if (!place) return void map.setAttribute('aria-label', 'Map of central Colombo')
      const link = links.get(place)!
      link.setAttribute('aria-current', 'location')
      nav.scrollTo({ left: link.offsetLeft - (nav.clientWidth - link.offsetWidth) / 2, behavior: 'smooth' })
      map.setAttribute('aria-label', `Map of central Colombo. You are near ${place.name}.`)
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
      hint.innerHTML = '<span class="keys">Drive with WASD or the arrow keys. Space brakes, R restarts.</span><span class="thumbs">Steer with the left pad. Hold Go to drive.</span>'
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
