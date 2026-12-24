/** The streets as lines to drive along, and a driver who follows one. Shared by soak and verify. */

export const bearing = ([ax, az], [bx, bz]) => Math.atan2(bx - ax, az - bz)
/** How far to turn from b to a, the short way round. */
export const turn = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
const long = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0)

/** Points every half metre along a line. */
export const walk = (points) => points.slice(1).flatMap((b, i) => { const a = points[i], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2)); return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]) })

/** Every street once in each direction it may be driven. `side` is how far left of its middle to drive, `up` a flyover. */
export const lanesOf = (scene) => scene.roads.flatMap(([from, to, oneway, , width, ...flat], i) => {
  const points = Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2] / 10, flat[i * 2 + 1] / 10]), lane = { from, to, side: oneway ? 0 : width / 40, points, up: scene.raised.some(([road]) => road === i) }
  return oneway ? [lane] : [lane, { ...lane, from: to, to: from, points: [...points].reverse() }]
})

/** What comes after a lane, or before it, along the straightest street. */
export function extend(lanes, lane, forward, metres) {
  let end = lane, extra = []
  while (long(extra) < metres) {
    const tip = forward ? bearing(...end.points.slice(-2)) : bearing(...end.points.slice(0, 2))
    const next = lanes.filter((l) => (forward ? l.from === end.to && l.to !== end.from : l.to === end.from && l.from !== end.to))
      .map((l) => [Math.abs(turn(tip, forward ? bearing(...l.points.slice(0, 2)) : bearing(...l.points.slice(-2)))), l]).sort((a, b) => a[0] - b[0])[0]
    if (!next || next[0] > 0.6) break
    end = next[1]
    extra = forward ? [...extra, ...end.points] : [...end.points, ...extra]
  }
  return extra
}

export const keepLeft = (centre, side) => centre.map(([x, z], i) => { const h = bearing(centre[Math.max(0, i - 4)], centre[Math.min(centre.length - 1, i + 4)]); return [x - Math.cos(h) * side, z - Math.sin(h) * side] })

/** The street ahead of somebody standing on it, as points every half metre. */
export function streetAhead(scene, { x, z, heading }, metres) {
  const lanes = lanesOf(scene)
  let best = { away: Infinity }
  for (const lane of lanes) {
    const points = walk(lane.points)
    for (const [i, p] of points.entries()) {
      const away = Math.hypot(p[0] - x, p[1] - z)
      if (away < best.away && Math.abs(turn(bearing(p, points[i + 1] ?? lane.points.at(-1)), heading)) < 0.5) best = { away, lane, i }
    }
  }
  return keepLeft(walk([...best.lane.points, ...extend(lanes, best.lane, true, metres)]).slice(best.i), best.lane.side)
}

/** What a careful driver does next, `at` being the point of the line they had reached: stay on it, and off whoever is in front. */
export function follow(line, at, { x, z, heading, speed, traffic }) {
  const away = (i) => Math.hypot(line[i][0] - x, line[i][1] - z)
  for (let i = at + 1; i < Math.min(line.length, at + 20); i++) if (away(i) <= away(at)) at = i
  const off = turn(bearing([x, z], line[Math.min(line.length - 1, at + 16)]), heading)
  const brake = traffic.some((c) => {
    const rx = c.x - x, rz = c.z - z, ahead = rx * Math.sin(heading) - rz * Math.cos(heading), side = rx * Math.cos(heading) + rz * Math.sin(heading)
    // Keep a car length to whoever is in front, and more the faster they are being approached.
    return ahead > 0 && Math.abs(side) < 2.4 && (ahead < 6.5 || (ahead < 9 + speed * 1.2 && c.speed < speed + 0.5))
  })
  return { at, steer: off > 0.03 ? 1 : off < -0.03 ? -1 : 0, brake }
}
