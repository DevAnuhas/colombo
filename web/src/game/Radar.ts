import type { SceneData } from '../street/scene'
import { coastalRoad, distance, type Point } from './Roads'
import { radarHalfAngle, radarRange, type Patrol } from './Police'

/** The overview is too small to see a turn or a patrol's field of view.
 * Cache local streets at one pixel per two metres, then crop around the player. */
export function createRadar({ roads, map }: SceneData, x0: number, z0: number, span: number) {
  const sheet = document.createElement('canvas')
  sheet.width = span / 2
  sheet.height = (span + 1400) / 2
  const c = sheet.getContext('2d')!
  c.fillStyle = '#23313b'
  c.fillRect(0, 0, sheet.width, sheet.height)
  c.setTransform(0.5, 0, 0, 0.5, -x0 / 2, -z0 / 2)
  const trace = (pts: number[], i: number, scale: number) => {
    c.moveTo(pts[i] * scale, pts[i + 1] * scale)
    for (i += 2; i < pts.length; i += 2) c.lineTo(pts[i] * scale, pts[i + 1] * scale)
  }
  for (const kind of ['green', 'sea', 'lake'] as const) {
    c.fillStyle = kind === 'green' ? '#2b5141' : '#124d69'
    c.beginPath()
    for (const ring of map[kind]) {
      trace(ring, 0, 1)
      c.closePath()
    }
    c.fill('evenodd')
  }
  c.beginPath()
  trace([x0, 1335, 258, 1335, 342, 1785, 455, 2200, 604, 2735, x0, 2735], 0, 1)
  c.fillStyle = '#124d69'
  c.fill()
  c.lineCap = c.lineJoin = 'round'
  for (const edge of [true, false])
    for (const road of [...roads, coastalRoad]) {
      c.beginPath()
      trace(road, 5, 0.1)
      c.lineWidth = road[4] / 10 + (edge ? 4 : 0)
      c.strokeStyle = edge ? '#10202a' : road[3] === 0 ? '#64727c' : '#a6b5be'
      c.stroke()
    }
  return (live: CanvasRenderingContext2D, size: number, at: Point, route: Point[], patrols: Patrol[]) => {
    const mid = size / 2,
      scale = size / 330
    const x = (v: number) => mid + (v - at.x) * scale,
      y = (v: number) => mid + (v - at.z) * scale
    live.fillStyle = '#192831'
    live.fillRect(0, 0, size, size)
    live.drawImage(sheet, (at.x - x0 - 165) / 2, (at.z - z0 - 165) / 2, 165, 165, 0, 0, size, size)
    const dot = (cx: number, cy: number, r: number, color: string) => {
      live.beginPath()
      live.arc(cx, cy, r, 0, 2 * Math.PI)
      live.fillStyle = color
      live.fill()
    }
    if (route.length) {
      live.beginPath()
      live.moveTo(mid, mid)
      for (const pt of route) live.lineTo(x(pt.x), y(pt.z))
      live.lineJoin = 'round'
      live.lineWidth = 6
      live.strokeStyle = '#092c30'
      live.stroke()
      live.lineWidth = 3.5
      live.strokeStyle = '#66ffcd'
      live.stroke()
      const goal = route.at(-1)!
      const k = Math.max(1, Math.abs(goal.x - at.x) / 140, Math.abs(goal.z - at.z) / 140)
      if (distance(at, goal) > 14) {
        const cx = mid + (x(goal.x) - mid) / k,
          cy = mid + (y(goal.z) - mid) / k
        dot(cx, cy, 6, '#16232c')
        dot(cx, cy, 4, '#70ffcf')
      }
    }
    for (const car of patrols) {
      const cx = x(car.x),
        cy = y(car.z),
        dir = car.heading - Math.PI / 2
      live.beginPath()
      live.moveTo(cx, cy)
      live.arc(cx, cy, radarRange * scale, dir - radarHalfAngle, dir + radarHalfAngle)
      live.fillStyle = car.sees ? '#ff4857a8' : '#4388ff9e'
      live.fill()
      dot(cx, cy, 4, '#3976ff')
      dot(cx, cy, 2, '#ff3854')
    }
    live.font = 'bold 11px sans-serif'
    live.fillStyle = 'white'
    live.fillText('N', mid - 4, 14)
  }
}
