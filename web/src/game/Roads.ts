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
export const coastalRoad = [-1, -2, 0, 2, 120, ...coast.flat().map((n) => n * 10)]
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

/** `y` is the height of a flyover. A link leads to the next node over so many metres of a road. */
interface Node extends Point {
  y: number
  links: { to: Node; length: number; road: number; wrong: boolean }[]
}
/** One state per node and the road that led there, as a turn depends on where one comes from. */
interface Step {
  node: Node
  road: number
  cost: number
  from: Step | null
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
  private readonly banned: Set<string>
  constructor({ roads, raised, banned }: Pick<SceneData, 'roads' | 'raised' | 'banned'>) {
    this.banned = new Set(banned.map(String))
    const heights = new Map(raised.map(([road, ...cm]) => [road, cm]))
    const junctions = new Map<number, Node>()
    for (const [number, road] of [...roads, coastalRoad].entries()) {
      const [start, end, oneWay, , width, ...pts] = road
      let prev: Node | undefined
      for (let i = 0; i < pts.length; i += 2) {
        const id = i === 0 ? start : i === pts.length - 2 ? end : undefined
        let node = id === undefined ? undefined : id === -1 ? this.nearest(shoreRoad[0]) : junctions.get(id)
        if (!node) {
          node = { x: pts[i] / 10, z: pts[i + 1] / 10, y: (heights.get(number)?.[i / 2] ?? 0) / 100, links: [] }
          this.nodes.push(node)
          if (id !== undefined) junctions.set(id, node)
        }
        if (prev) {
          const length = distance(prev, node),
            heading = bearing(prev, node)
          const line = { a: prev, b: node, heading, length, half: width / 20 }
          if (road === coastalRoad) this.extension.push(line)
          if (length > 5 && !heights.has(number)) this.segments.push(line) // on foot, and for police cars to come from
          // Add intermediate nodes so navigation can join a long boulevard mid-block.
          let last = prev
          for (let j = 1; j <= Math.ceil(length / 20); j++) {
            const k = Math.ceil(length / 20)
            const next: Node = j === k ? node : { ...along(prev, heading, (j * length) / k), y: prev.y + ((node.y - prev.y) * j) / k, links: [] }
            if (next !== node) this.nodes.push(next)
            last.links.push({ to: next, length: length / k, road: number, wrong: false })
            next.links.push({ to: last, length: length / k, road: number, wrong: !!oneWay })
            last = next
          }
        }
        prev = node
      }
    }
  }

  /** The edge of the nearest road, on the side where one drives, and which way that goes. */
  kerb(p: Point, inset = 1.5): Point & { heading: number } {
    let best = this.segments[0], at: Point = p, gap = Infinity
    for (const line of this.segments) {
      const dot = (p.x - line.a.x) * Math.sin(line.heading) - (p.z - line.a.z) * Math.cos(line.heading), on = along(line.a, line.heading, Math.min(line.length, Math.max(0, dot))), d = distance(on, p) - line.half * 0.5
      if (d < gap) { gap = d; best = line; at = on }
    }
    return { ...along(at, best.heading, 0, -Math.max(0, best.half - inset)), heading: best.heading }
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

  nearest(p: Point & { y?: number }) {
    let best = this.nodes[0],
      gap = Infinity
    for (const node of this.nodes) {
      const d = (node.x - p.x) ** 2 + (node.z - p.z) ** 2 + ((node.y - (p.y ?? 0)) * 6) ** 2
      if (d < gap) {
        gap = d
        best = node
      }
    }
    return best
  }

  /**
   * A* on the same streets as traffic. It never leads the wrong way down a one-way street or through a turn that is not
   * allowed; only the police do that, when it is shorter. Replan after moving, never per frame.
   */
  route(p: Point & { y?: number }, goal: Point, lawless = false): Point[] {
    const start = this.nearest(p),
      end = this.nearest(goal)
    const best = new Map<Node, Map<number, number>>()
    const frontier = [{ step: { node: start, road: -1, cost: 0, from: null } as Step, f: distance(start, end) }]
    while (frontier.length) {
      const { step } = pop(frontier),
        { node, road, cost } = step
      if (node === end) {
        const path: Point[] = [goal]
        for (let s: Step | null = step; s; s = s.from) path.push({ x: s.node.x, z: s.node.z })
        return path.reverse()
      }
      if (cost > (best.get(node)?.get(road) ?? Infinity)) continue
      for (const link of node.links) {
        if (!lawless && (link.wrong || link.to === step.from?.node || (link.road !== road && this.forbidden(step, link.road)))) continue
        const next = cost + link.length * (link.wrong ? 1.4 : 1)
        let seen = best.get(link.to)
        if (!seen) best.set(link.to, (seen = new Map()))
        if (next >= (seen.get(link.road) ?? Infinity)) continue
        seen.set(link.road, next)
        push(frontier, { step: { node: link.to, road: link.road, cost: next, from: step }, f: next + distance(link.to, end) })
      }
    }
    return lawless ? [goal] : this.route(p, goal, true)
  }

  /** A turn into `road` that is banned after the last one or two roads driven. */
  private forbidden(step: Step, road: number) {
    let before: Step | null = step
    while (before && before.road === step.road) before = before.from
    return this.banned.has(`${step.road},${road}`) || this.banned.has(`${before?.road},${step.road},${road}`)
  }
}

/** A binary heap by `f`, smallest first. */
function push<T extends { f: number }>(heap: T[], item: T) {
  let i = heap.push(item) - 1
  while (i) {
    const up = (i - 1) >> 1
    if (heap[up].f <= item.f) break
    heap[i] = heap[up]
    i = up
  }
  heap[i] = item
}
function pop<T extends { f: number }>(heap: T[]) {
  const top = heap[0],
    item = heap.pop()!
  for (let i = 0; heap.length; ) {
    let k = 2 * i + 1
    if (k + 1 < heap.length && heap[k + 1].f < heap[k].f) k++
    if (k >= heap.length || heap[k].f >= item.f) {
      heap[i] = item
      break
    }
    heap[i] = heap[k]
    i = k
  }
  return top
}
