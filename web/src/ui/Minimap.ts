/** North-up map of the whole drivable area, drawn once from the street data, with an arrow for the player on top. */
import { type Point } from '../game/Roads'
import { createRadar } from '../game/Radar'
import { type Patrol } from '../game/Police'
import type { Place } from '../places'
import type { SceneData } from '../street/scene'
import type { Manifest } from '../tiles/format'

export function createMinimap(canvas: HTMLCanvasElement, street: SceneData, { grid: { x0, z0, n }, tileSize }: Manifest, places: Place[]) {
  const { roads,map } = street
  const span = n * tileSize, paper = document.createElement('canvas'), live = canvas.getContext('2d')!
  const radar = createRadar(street,x0,z0,span)
  let size = 0, density = 1, drawn = '', red = ''

  /** Everything that does not move. */
  const print = () => {
    size = canvas.clientWidth
    density = Math.min(devicePixelRatio, 3)
    if (!size) return
    paper.width = paper.height = canvas.width = canvas.height = Math.round(size * density)
    drawn = ''
    const style = getComputedStyle(canvas), ink = (name: string) => style.getPropertyValue(`--map-${name}`)
    red = style.getPropertyValue('--tuk')
    const c = paper.getContext('2d')!, px = span / size // metres to a CSS pixel
    const world = () => c.setTransform(paper.width / span, 0, 0, paper.width / span, (-x0 * paper.width) / span, (-z0 * paper.width) / span)
    const trace = (points: number[], from: number, unit: number) => { for (let i = from; i < points.length; i += 2) c[i === from ? 'moveTo' : 'lineTo'](points[i] * unit, points[i + 1] * unit) }

    c.fillStyle = ink('land')
    c.fillRect(0, 0, paper.width, paper.width)
    world()
    for (const kind of ['green', 'sea', 'lake'] as const) {
      c.beginPath()
      for (const ring of map[kind]) { trace(ring, 0, 1); c.closePath() }
      c.fillStyle = ink(kind === 'green' ? 'green' : 'water')
      c.fill('evenodd')
    }
    c.lineCap = c.lineJoin = 'round'
    const wide = size > 160 ? 1 : 0.8
    for (const [ink_, ranks] of [['side', [[0, 0.7]]], ['edge', [[1, 2.3], [2, 3.2]]], ['road', [[1, 1.3], [2, 2]]]] as const) for (const [rank, width] of ranks) {
      c.beginPath()
      for (const road of roads) if (road[3] === rank) trace(road, 5, 0.1)
      c.strokeStyle = ink(ink_)
      c.lineWidth = width * wide * px
      c.stroke()
    }

    c.setTransform(density, 0, 0, density, 0, 0)
    c.textAlign = 'center'
    c.textBaseline = 'alphabetic'
    const roomy = size > 160
    for (const { pin, name, sight, label, aside } of places) {
      const x = (pin[0] - x0) / px, y = (pin[1] - z0) / px, r = roomy ? 4 : 3.2
      c.beginPath()
      c.arc(x, y, r, 0, 7)
      c.fillStyle = ink('pin')
      c.strokeStyle = ink('text')
      c.lineWidth = 1.2
      c.fill()
      c.stroke()
      const lines = roomy && sight ? [name, sight] : [name]
      lines.forEach((text, i) => {
        c.font = `${i ? 500 : 650} ${i ? 10 : roomy ? 11.5 : size > 120 ? 10 : 9}px ${style.fontFamily}`
        const half = c.measureText(text).width / 2 + 4, at = Math.max(half, Math.min(size - half, aside ? x + half - 10 : x))
        const base = label === 'below' ? y + r + 11 + i * 11 : y - r - 5 - (lines.length - 1 - i) * 11
        c.lineWidth = 3
        c.lineJoin = 'round'
        c.strokeStyle = ink('halo')
        c.strokeText(text, at, base)
        c.fillStyle = ink('text')
        c.fillText(text, at, base)
      })
    }
  }
  new ResizeObserver(print).observe(canvas)
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', print)

  return {
    update(x: number, z: number, heading: number, route: Point[] = [], patrols: Patrol[] = []) {
      if (!size) return
      const local = route.length || patrols.length || z > 1280
      const at = local ? [size/2,size/2] : [(x-x0)*size/span,(z-z0)*size/span]
      const state = [at[0].toFixed(1),at[1].toFixed(1),heading.toFixed(2)].join()
      if (!local && state === drawn) return
      drawn = local ? '' : state
      live.setTransform(density,0,0,density,0,0)
      live.clearRect(0,0,size,size)
      if (local) radar(live,size,{x,z},route,patrols)
      else live.drawImage(paper,0,0,size,size)
      live.translate(at[0],at[1])
      live.rotate(heading)
      const k = size > 160 ? 1 : 0.85
      live.scale(k, k)
      live.beginPath()
      live.moveTo(0, -9.5)
      live.lineTo(6.5, 6.5)
      live.lineTo(0, 3.2)
      live.lineTo(-6.5, 6.5)
      live.closePath()
      live.lineJoin = 'round'
      live.lineWidth = 4
      live.strokeStyle = '#fff'
      live.stroke()
      live.fillStyle = red
      live.fill()
    },
  }
}
