import type { SceneData } from '../street/scene'

export interface Point {
  x: number
  z: number
}
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export const angle = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
export const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z)
export const along = (p: Point, h: number, d: number, side = 0) => ({
  x: p.x + Math.sin(h) * d + Math.cos(h) * side,
  z: p.z - Math.cos(h) * d + Math.sin(h) * side,
})

// The street graph stops at Kollupitiya. The resident outskirts meshes continue
// south. OSM centre lines (metres) through Station Road onto Marine Drive.
const coast = [
  [357, 1217],
  [364, 1241],
  [412, 1395],
  [458, 1535],
  [502, 1672],
  [516, 1745],
  [441, 1769],
  [384, 1785],
  [385, 1798],
  [388, 1828],
  [398, 1871],
  [406, 1902],
  [436, 2010],
  [464, 2106],
  [478, 2160],
  [498, 2225],
  [518, 2305],
  [552, 2429],
  [589, 2562],
]
export const shoreRoad = coast.map(([x, z]) => ({ x, z }))
export const coastalRoad = [283, -1, 0, 2, 120, ...coast.flat().map((n) => n * 10)]
export const circuit = [
  [105, 484],
  [155, 622],
  [215, 803],
  [287, 1016],
  [357, 1217],
  [412, 1395],
  [479, 1601],
  [516, 1745],
  [441, 1769],
  [384, 1785],
  [406, 1902],
  [464, 2106],
  [518, 2305],
  [552, 2429],
].map(([x, z]) => ({ x, z }))

interface Node extends Point {
  links: Map<Node, number>
}
export interface Segment {
  a: Point
  b: Point
  heading: number
  length: number
  half: number
}

export class Roads {
  readonly segments: Segment[] = []
  private readonly nodes: Node[] = []
  private readonly extension: Segment[] = []
  constructor({ roads }: SceneData) {
    const junctions = new Map<number, Node>()
    for (const road of [...roads, coastalRoad]) {
      const [start, end, oneWay, , width, ...pts] = road
      let prev: Node | undefined
      for (let i = 0; i < pts.length; i += 2) {
        const id = i === 0 ? start : i === pts.length - 2 ? end : undefined
        let node = id === undefined ? undefined : junctions.get(id)
        if (!node) {
          node = { x: pts[i] / 10, z: pts[i + 1] / 10, links: new Map() }
          this.nodes.push(node)
          if (id !== undefined) junctions.set(id, node)
        }
        if (prev) {
          const length = distance(prev, node),
            heading = bearing(prev, node)
          const line = { a: prev, b: node, heading, length, half: width / 20 }
          if (road === coastalRoad) this.extension.push(line)
          if (length > 5) this.segments.push(line)
          // Add intermediate nodes so navigation can join a long boulevard mid-block.
          let last = prev
          for (let j = 1; j <= Math.ceil(length / 20); j++) {
            const k = Math.ceil(length / 20)
            const next: Node = j === k ? node : { ...along(prev, heading, (j * length) / k), links: new Map() }
            if (next !== node) this.nodes.push(next)
            last.links.set(next, length / k)
            next.links.set(last, (length / k) * (oneWay ? 3 : 1))
            last = next
          }
        }
        prev = node
      }
    }
  }

  /** Constrain the extra drivable strip to the roads actually represented in the backdrop. */
  constrain(p: Point) {
    if (p.z <= 1329) return
    let gap = Infinity,
      point = p
    for (const line of this.extension) {
      const { a, heading, length } = line
      const dot = (p.x - a.x) * Math.sin(heading) - (p.z - a.z) * Math.cos(heading)
      const closest = along(a, heading, Math.min(length, Math.max(0, dot)))
      if (distance(closest, p) < gap) {
        point = closest
        gap = distance(closest, p)
      }
    }
    if (gap <= 6) return
    if (p.z - 1329 < gap - 6) p.z = 1329
    else Object.assign(p, along(point, bearing(point, p), 6))
  }

  nearest(p: Point) {
    let best = this.nodes[0],
      gap = Infinity
    for (const node of this.nodes) {
      const d = (node.x - p.x) ** 2 + (node.z - p.z) ** 2
      if (d < gap) {
        gap = d
        best = node
      }
    }
    return best
  }

  /** A* on the same junctions as traffic. Replan after moving, never per frame. */
  route(p: Point, goal: Point): Point[] {
    const start = this.nearest(p),
      end = this.nearest(goal)
    const frontier = new Map([[start, 0]]),
      cost = new Map([[start, 0]]),
      parent = new Map<Node, Node>()
    while (frontier.size) {
      let here = start,
        min = Infinity
      for (const [node, f] of frontier)
        if (f < min) {
          min = f
          here = node
        }
      if (here === end) {
        const path: Point[] = [goal]
        for (let n: Node | undefined = end; n; n = parent.get(n)) path.push({ x: n.x, z: n.z })
        return path.reverse()
      }
      frontier.delete(here)
      for (const [next, len] of here.links) {
        const g = cost.get(here)! + len
        if (g >= (cost.get(next) ?? Infinity)) continue
        cost.set(next, g)
        parent.set(next, here)
        frontier.set(next, g + distance(next, end))
      }
    }
    return [goal]
  }
}
