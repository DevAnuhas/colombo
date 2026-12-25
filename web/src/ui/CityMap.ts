/** The city from above, for the minimap and the big map: drawn once in squares that are kept, from the data the streets use. */
import { coastalRoad } from '../game/Roads'
import type { SceneData } from '../street/scene'
import type { Manifest } from '../tiles/format'

const SIDE = 250 // metres of a square
const KEPT = { near: 40, far: 330 } // squares to remember
/** `edge` is what a road is drawn on. Roads come in three ranks, from side streets up. */
export interface Paint { land: string; water: string; green: string; edge: string; roads: [string, string, string]; building: string }

interface Street { pts: number[]; half: number; rank: number; box: [number, number, number, number] }
type Box = [x0: number, z0: number, x1: number, z1: number]
const boxOf = (pts: ArrayLike<number>, grow = 0): Box => {
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pts.length; i += 2) {
    box[0] = Math.min(box[0], pts[i] - grow)
    box[1] = Math.min(box[1], pts[i + 1] - grow)
    box[2] = Math.max(box[2], pts[i] + grow)
    box[3] = Math.max(box[3], pts[i + 1] + grow)
  }
  return box
}
const meets = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

export class CityMap {
  private readonly streets: Street[]
  private readonly areas: Record<'sea' | 'lake' | 'green', { pts: number[]; box: Box }[]>
  /** Outlines of buildings, by the square they are in. They come with the tiles. */
  private readonly houses = new Map<string, Float32Array[]>()
  private readonly known = new Set<string>()
  private readonly sheets = new Map<string, { canvas: HTMLCanvasElement; houses: number }>()
  /** Everything there is a map of. */
  readonly edge: Box
  constructor({ roads, map }: SceneData, { grid: { x0, z0, n }, tileSize }: Manifest) {
    const span = n * tileSize
    this.edge = [x0, z0, x0 + span, 2735]
    this.streets = [...roads, coastalRoad].map(([, , , rank, width, ...flat]) => {
      const pts = flat.map((v) => v / 10)
      return { pts, half: width / 20, rank, box: boxOf(pts, width / 20 + 3) }
    })
    const shapes = (rings: number[][]) => rings.map((pts) => ({ pts, box: boxOf(pts) }))
    const coast = [x0, z0 + span, 258, z0 + span, 342, 1785, 455, 2200, 604, 2735, x0, 2735], west = [x0 - 4000, z0 - 4000, x0 + 1, z0 - 4000, x0 + 1, 7000, x0 - 4000, 7000]
    this.areas = { sea: shapes([...map.sea, coast, west]), lake: shapes(map.lake), green: shapes(map.green) }
  }

  /** Walls of a tile that has loaded: closed outlines, one after the other. */
  build(owner: string, walls: Float32Array) {
    if (this.known.has(owner)) return
    this.known.add(owner)
    for (let i = 0, from = 0; i < walls.length; i += 4) {
      const next = i + 4 < walls.length && Math.hypot(walls[i + 2] - walls[i + 4], walls[i + 3] - walls[i + 5]) < 0.05
      if (next) continue
      const ring = new Float32Array((i + 4 - from) / 2)
      for (let k = 0; k < ring.length / 2; k++) { ring[k * 2] = walls[from + k * 4]; ring[k * 2 + 1] = walls[from + k * 4 + 1] }
      from = i + 4
      const [ax, az, bx, bz] = boxOf(ring)
      for (let cx = Math.floor(ax / SIDE); cx <= Math.floor(bx / SIDE); cx++) for (let cz = Math.floor(az / SIDE); cz <= Math.floor(bz / SIDE); cz++) {
        const key = `${cx},${cz}`, list = this.houses.get(key)
        if (list) list.push(ring)
        else this.houses.set(key, [ring])
      }
    }
  }

  /** One square, `scale` pixels to the metre. */
  private sheet(name: string, paint: Paint, scale: number, cx: number, cz: number) {
    const key = `${name}${scale}:${cx},${cz}`, houses = this.houses.get(`${cx},${cz}`), old = this.sheets.get(key)
    if (old && old.houses === (houses?.length ?? 0)) {
      this.sheets.delete(key) // the last one used is the last one to go
      this.sheets.set(key, old)
      return old.canvas
    }
    const canvas = old?.canvas ?? document.createElement('canvas'), size = Math.ceil(SIDE * scale)
    canvas.width = canvas.height = size
    const c = canvas.getContext('2d')!, x0 = cx * SIDE, z0 = cz * SIDE, box: Box = [x0, z0, x0 + SIDE, z0 + SIDE]
    c.fillStyle = paint.land
    c.fillRect(0, 0, size, size)
    c.setTransform(size / SIDE, 0, 0, size / SIDE, (-x0 * size) / SIDE, (-z0 * size) / SIDE)
    const trace = (pts: ArrayLike<number>) => { for (let i = 0; i < pts.length; i += 2) c[i ? 'lineTo' : 'moveTo'](pts[i], pts[i + 1]) }
    for (const kind of ['green', 'sea', 'lake'] as const) {
      c.beginPath()
      for (const area of this.areas[kind]) if (meets(area.box, box)) { trace(area.pts); c.closePath() }
      c.fillStyle = kind === 'green' ? paint.green : paint.water
      c.fill('evenodd')
    }
    if (houses && scale > 0.8) {
      c.beginPath()
      for (const ring of houses) { trace(ring); c.closePath() }
      c.fillStyle = paint.building
      c.fill('nonzero')
    }
    c.lineCap = c.lineJoin = 'round'
    const near = this.streets.filter((s) => meets(s.box, box)).sort((a, b) => a.rank - b.rank), least = 1.5 / scale // never thinner than a line one can see
    for (const pass of [0, 1]) for (const { pts, half, rank } of near) {
      c.beginPath()
      trace(pts)
      c.lineWidth = Math.max(least * (1 + rank * 0.6), half * 2) + (pass ? 0 : Math.max(1.6 / scale, 2.2))
      c.strokeStyle = pass ? paint.roads[rank] : paint.edge
      c.stroke()
    }
    this.sheets.set(key, { canvas, houses: houses?.length ?? 0 })
    const most = scale > 1 ? KEPT.near : KEPT.far, same = [...this.sheets.keys()].filter((k) => k.startsWith(`${name}${scale}:`))
    if (same.length > most) this.sheets.delete(same[0])
    return canvas
  }

  /** Fill a canvas whose axes are in metres already. `view` is the part of the world it shows. */
  draw(c: CanvasRenderingContext2D, name: string, paint: Paint, scale: number, view: Box) {
    for (let cx = Math.floor(view[0] / SIDE); cx * SIDE < view[2]; cx++) for (let cz = Math.floor(view[1] / SIDE); cz * SIDE < view[3]; cz++)
      c.drawImage(this.sheet(name, paint, scale, cx, cz), cx * SIDE, cz * SIDE, SIDE + 0.4, SIDE + 0.4)
  }
}
