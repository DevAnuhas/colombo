/** The minimap: always turned the way the camera looks, and tilted like a road ahead when driving. */
import { HALF, SIGHT } from '../game/Police'
import { distance, type Point } from '../game/Roads'
import type { Sandbox } from '../game/Sandbox'
import type { CityMap, Paint } from './CityMap'
import { stamp } from './icons'

const paint: Paint = { land: '#8f9096', water: '#2f6d7e', green: '#7f9479', edge: '#77787c', roads: ['#c9c3b2', '#dcd6c4', '#efe9d6'], building: '#a5a6ac' }
export const ROUTE = '#ff5fa2'
const LENS = 330 // pixels from the eye to the map, for the perspective
const turn = (x: number, y: number, sin: number, cos: number) => [x * cos + y * sin, y * cos - x * sin]

export function createRadar(frame: HTMLElement, city: CityMap) {
  frame.innerHTML = '<div class="ground"><canvas></canvas></div><canvas class="blips"></canvas><span class="far"></span>'
  const [land, blips] = frame.querySelectorAll('canvas'), far = frame.querySelector<HTMLElement>('.far')!, ground = frame.querySelector<HTMLElement>('.ground')!
  const c = land.getContext('2d')!, o = blips.getContext('2d')!, handheld = matchMedia('(pointer: coarse)').matches
  let w = 0, h = 0, density = 1, tilt = 0, scale = 1.5, frames = 0
  const measure = () => {
    w = frame.clientWidth
    h = frame.clientHeight
    density = Math.min(devicePixelRatio, 2)
    // Tilted, the map shows much more of what is ahead, so the sheet is larger than its frame.
    land.width = Math.round(w * 2 * density)
    land.height = Math.round(h * 2.7 * density)
    land.style.cssText = `width:${w * 2}px;height:${h * 2.7}px;left:${-w / 2}px;top:${h * 0.64 - h * 2}px;transform-origin:50% ${h * 2}px`
    blips.width = Math.round(w * density)
    blips.height = Math.round(h * density)
  }
  new ResizeObserver(measure).observe(frame)

  return {
    /** `yaw` is where the camera looks. */
    update(dt: number, game: Sandbox, yaw: number) {
      if (!w || frame.hidden || (handheld && frames++ % 2)) return
      const { player, ride, police, jobs, spots, foot } = game, seen = police.seen && police.stars > 0, wanted = police.stars > 0
      tilt += ((ride ? 0.88 : 0) - tilt) * Math.min(1, dt * 4)
      const zoom = (ride ? 1.5 - Math.min(0.62, ride.pace * 0.024) : 1.9) * Math.min(1.15, w / 300)
      scale += (zoom - scale) * Math.min(1, dt * 1.6)
      const ax = w, ay = h * 2, sin = Math.sin(yaw), cos = Math.cos(yaw), { x, z } = player

      // --- The ground, on a sheet that CSS lays down
      c.setTransform(density, 0, 0, density, 0, 0)
      c.fillStyle = paint.water
      c.fillRect(0, 0, w * 2, h * 2.7)
      c.translate(ax, ay)
      c.rotate(-yaw)
      c.scale(scale, scale)
      c.translate(-x, -z)
      const reach = Math.hypot(w, h * 2) / scale
      city.draw(c, 'radar', paint, handheld ? 1.6 : 2.4, [Math.max(city.edge[0] - 500, x - reach), Math.max(city.edge[1] - 500, z - reach), x + reach, z + reach])
      const { route } = game
      if (route.length) {
        c.beginPath()
        c.moveTo(x, z)
        for (const p of route) c.lineTo(p.x, p.z)
        c.lineCap = c.lineJoin = 'round'
        c.lineWidth = Math.max(6, 6.5 / scale) // as wide as the road
        c.strokeStyle = ROUTE
        c.stroke()
      }
      if (wanted && !seen) for (const eye of police.eyes) { // stay out of these
        c.beginPath()
        c.moveTo(eye.x, eye.z)
        c.arc(eye.x, eye.z, eye.car ? SIGHT : SIGHT * 0.7, eye.heading - Math.PI / 2 - HALF, eye.heading - Math.PI / 2 + HALF)
        c.closePath()
        c.fillStyle = 'rgb(74 132 255 / 0.45)'
        c.fill()
      }
      const lie = `perspective(${LENS}px) rotateX(${tilt.toFixed(3)}rad)`
      if (land.style.transform !== lie) land.style.transform = lie
      ground.classList.toggle('driving', tilt > 0.4)

      // --- Signs stand up on it
      o.setTransform(density, 0, 0, density, 0, 0)
      o.clearRect(0, 0, w, h)
      const cx = w / 2, cy = h * 0.64
      /** Where a place is in the frame. */
      const put = (p: Point) => {
        const [mx, my] = turn((p.x - x) * scale, (p.z - z) * scale, sin, cos), depth = LENS - my * Math.sin(tilt)
        if (depth < 30) return [cx + mx * 20, cy + 4000]
        const k = LENS / depth
        return [cx + mx * k, cy + my * Math.cos(tilt) * k]
      }
      const inset = 11
      const place = (p: Point, rim: boolean, sign: (x: number, y: number, out: boolean) => void) => {
        const [px, py] = put(p), out = px < inset || px > w - inset || py < inset || py > h - inset
        if (!out) return sign(px, py, false)
        if (!rim) return
        const dx = px - cx, dy = py - cy, k = Math.min(dx > 0 ? (w - inset - cx) / dx : dx < 0 ? (inset - cx) / dx : Infinity, dy > 0 ? (h - inset - cy) / dy : dy < 0 ? (inset - cy) / dy : Infinity)
        sign(cx + dx * k, cy + dy * k, true)
      }
      const r = handheld ? 7 : 8.5
      if (!wanted || jobs.active) {
        for (const b of [...spots.blips, ...jobs.blips]) if (b.rim || distance(b, player) < 260) place(b, !!b.rim, (px, py) => stamp(o, b.icon, px, py, r))
      }
      if (game.pin && !jobs.target) place(game.pin, true, (px, py) => stamp(o, 'pin', px, py, r))
      const beat = Math.floor(performance.now() / 240) % 2
      if (wanted) for (const eye of police.eyes) place(eye, seen, (px, py) => {
        o.beginPath()
        o.arc(px, py, eye.car ? 5 : 3.6, 0, 7)
        o.fillStyle = seen ? (beat ? '#ff3d4e' : '#3d6bff') : '#5b8dff'
        o.strokeStyle = 'rgb(10 12 24 / 0.9)'
        o.lineWidth = 2
        o.stroke()
        o.fill()
      })
      place({ x, z: z - 1e5 }, true, (px, py) => {
        o.beginPath()
        o.arc(px, py, 9, 0, 7)
        o.fillStyle = '#14151f'
        o.fill()
        o.fillStyle = '#fff'
        o.font = '750 11px "Archivo Variable", sans-serif'
        o.textAlign = 'center'
        o.textBaseline = 'middle'
        o.fillText('N', px, py + 0.5)
      })
      // The player.
      o.save()
      o.translate(cx, cy)
      o.beginPath()
      o.arc(0, 0, 12, 0, 7)
      o.fillStyle = 'rgb(20 21 31 / 0.55)'
      o.fill()
      o.lineWidth = 1.5
      o.strokeStyle = 'rgb(255 255 255 / 0.65)'
      o.stroke()
      o.rotate((ride ? ride.heading : foot.heading) - yaw)
      o.beginPath()
      o.moveTo(0, -7.5)
      o.lineTo(5.6, 6)
      o.lineTo(0, 3)
      o.lineTo(-5.6, 6)
      o.closePath()
      o.fillStyle = wanted && !seen ? '#a9b4c9' : '#fff'
      o.fill()
      o.restore()

      const metres = game.wayLeft, text = metres ? (metres < 950 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`) : ''
      if (far.textContent !== text) far.textContent = text
      frame.dataset.police = seen ? (beat ? 'red' : 'blue') : ''
    },
  }
}
