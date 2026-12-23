// Hours of driving without a browser: ambient traffic around a parked and a moving player, then random drives into
// everything, then a trip over every bridge. Fails on vehicles that overlap or jam, on a tuk-tuk that gets stuck, and
// on a deck that is not a smooth, clear road.
// Usage: pnpm soak [traffic|drives|bridges]
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { runnerImport } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url)), tiles = `${root}web/public/tiles/`, only = process.argv[2]
const failures = []
const check = (ok, text) => { console.log(`${ok ? 'pass' : 'FAIL'}  ${text}`); if (!ok) failures.push(text) }

// Just enough browser for the modules: a canvas nobody looks at, and the decode worker running in this thread.
globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: () => (x, y, w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4) }), set: () => true }) }) }
const answers = new Map()
globalThis.self = globalThis
globalThis.postMessage = (reply) => answers.get(reply.id)(reply)
globalThis.fetch = async (url) => new Response(readFileSync(url))

const load = async (path) => (await runnerImport(`${root}web/src/${path}`, { configFile: false, logLevel: 'error' })).module
const { Traffic, Collision, Vehicle, Fields, PerspectiveCamera, Scene, plantTrees, furnish } = await load('../../tester/soak.modules.ts')
await load('tiles/decode.worker.ts')

const manifest = JSON.parse(readFileSync(`${tiles}manifest.json`, 'utf8')), scene = JSON.parse(inflateRawSync(readFileSync(tiles + manifest.scene.file)))
const roads = scene.roads.map(([from, to, oneway, , width, ...flat]) => ({ from, to, oneway, half: width / 20, pts: flat.map((v) => v / 10) }))
const dice = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32

// --- Traffic ---------------------------------------------------------------------------------------------------------

/** Signed gap between two upright boxes (negative when they overlap), by separating axes. */
function gap(a, b) {
  let widest = -Infinity
  for (const h of [a.heading, a.heading + Math.PI / 2, b.heading, b.heading + Math.PI / 2]) {
    const ax = Math.sin(h), az = -Math.cos(h)
    const reach = (c) => Math.abs(Math.cos(c.heading - h)) * c.long + Math.abs(Math.sin(c.heading - h)) * c.wide
    widest = Math.max(widest, Math.abs((a.x - b.x) * ax + (a.z - b.z) * az) - reach(a) - reach(b))
  }
  return widest
}
/** How far a point is from the nearest carriageway. */
function offRoad(x, z) {
  let best = Infinity
  for (const { half, pts } of roads) for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], dx = pts[i + 2] - ax, dz = pts[i + 3] - az
    if (Math.abs(ax - x) > 400 || Math.abs(az - z) > 400) continue
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - half)
    if (best < 0) return best
  }
  return best
}

if (!only || only === 'traffic') {
  const SECONDS = 300, WARM_UP = 10
  let overlaps = 0, closest = Infinity, longest = 0, strays = 0, samples = 0
  for (const seed of [4, 11, 12]) for (const [name, x, z, heading, speed] of [
    ['Galle Face, parked in the lane', 74.8, 425.6, -0.35, 0], ['Galle Face, parked aside', 40, 425.6, -0.35, 0], ['Pettah, parked aside', 1020, -1090, 0.14, 0],
    ['Pettah, parked in the lane', 999, -1119, 0.14, 0], ['Red Mosque, facing one-way traffic', 706.3, -1319.1, 2.64, 0], ['Fort, parked', -213, -184, -0.28, 0], ['Beira Lake, parked on a junction', 828, 1157, 0.66, 0],
    ['Maradana, parked', 1700, 700, 0, 0], ['driving north from Galle Face', 74.8, 425.6, -0.35, 9], ['driving east through Slave Island', 300, 700, 1.4, 9],
  ]) {
    const collision = new Collision(), traffic = new Traffic(new Scene(), scene, collision, undefined, seed), camera = new PerspectiveCamera(60, 16 / 9, 0.4, 9000), player = { x, z, heading, speed }
    const stopped = new Map()
    let mine = { overlaps: 0, closest: Infinity, longest: 0, strays: 0, samples: 0, slow: 0, live: 0, worst: '' }, spent = 0
    for (let f = 0; f < SECONDS * 60; f++) {
      if (speed) { // a ghost that ignores the streets: the worst thing traffic can meet
        const t = (f / 60) * speed, turn = Math.floor(t / 900) % 2 ? -1 : 1, d = turn > 0 ? t % 900 : 900 - (t % 900)
        Object.assign(player, { x: x + Math.sin(heading) * d, z: z - Math.cos(heading) * d, heading: heading + (turn > 0 ? 0 : Math.PI) })
      }
      camera.position.set(player.x - Math.sin(player.heading) * 7, 2.6, player.z + Math.cos(player.heading) * 7)
      camera.lookAt(player.x, 1.7, player.z)
      camera.updateMatrixWorld()
      const began = performance.now()
      traffic.update(1 / 60, player, camera)
      spent += performance.now() - began
      if (f < WARM_UP * 60 || f % 6) continue
      const cars = traffic.positions
      mine.live += cars.length
      for (const [i, c] of cars.entries()) {
        mine.samples++
        const was = stopped.get(c.id)
        if (c.speed < 0.3) {
          mine.slow++
          if (!was || Math.hypot(was.x - c.x, was.z - c.z) > 1) stopped.set(c.id, { f, x: c.x, z: c.z }) // moved on, or came back somewhere else
          else if ((f - was.f) / 60 > mine.longest) { mine.longest = (f - was.f) / 60; mine.worst = `${c.x.toFixed(0)},${c.z.toFixed(0)}` }
        } else stopped.delete(c.id)
        for (const d of cars.slice(i + 1)) {
          if (Math.hypot(c.x - d.x, c.z - d.z) > c.long + d.long + 2) continue
          const g = gap(c, d)
          mine.closest = Math.min(mine.closest, g)
          if (g < 0) mine.overlaps++
        }
        if (f % 60 === 0) { const reach = c.long * 0.6; for (const s of [1, -1]) if (offRoad(c.x + Math.sin(c.heading) * reach * s, c.z - Math.cos(c.heading) * reach * s) > 0.5) { mine.strays++; mine.where = `${c.x.toFixed(0)},${c.z.toFixed(0)}` } }
      }
    }
    console.log(`      ${name.padEnd(36)} ${(mine.live / ((SECONDS - WARM_UP) * 10)).toFixed(0)} live, stopped ${((100 * mine.slow) / mine.samples).toFixed(1)}%, longest stop ${mine.longest.toFixed(1)} s at ${mine.worst}, overlaps ${mine.overlaps}, tightest gap ${mine.closest.toFixed(2)} m, off road ${mine.strays}${mine.where ? ` at ${mine.where}` : ''}, ${(spent / (SECONDS * 60)).toFixed(2)} ms a frame`)
    overlaps += mine.overlaps; closest = Math.min(closest, mine.closest); longest = Math.max(longest, mine.longest); strays += mine.strays; samples += mine.samples
  }
  check(overlaps === 0, `${overlaps} overlapping pairs in ${samples} vehicle samples, tightest gap ${closest.toFixed(2)} m`)
  check(longest <= 35, `longest standstill ${longest.toFixed(1)} s, a red light's worth`)
  check(strays / samples < 1e-4, `${strays} wheels over the kerb, squeezing round the player`)
}

// --- The whole city, loaded at once ----------------------------------------------------------------------------------

const collision = new Collision(), fields = new Fields(manifest), walls = []
if (only !== 'traffic') {
  for (const { id, tx, tz } of manifest.tiles) {
    const reply = await new Promise((done) => { answers.set(id, done); globalThis.onmessage({ data: { id, url: `${tiles}${id}.bin` } }) })
    if (reply.error) throw new Error(reply.error)
    collision.add(id, reply.tile.walls, reply.tile.shore)
    fields.write(tx, tz, reply.tile.fields, reply.tile.rise)
    for (const list of [reply.tile.walls, reply.tile.shore]) for (let i = 0; i < list.length; i += 4) walls.push(list.subarray(i, i + 4))
  }
  plantTrees(new Scene(), scene, collision)
  furnish(new Scene(), scene, collision)
}
const { x0, z0, n } = manifest.grid, span = n * manifest.tileSize, bounds = { x0: x0 + 6, z0: z0 + 6, x1: x0 + span - 6, z1: z0 + span - 6 }

// --- Driving into things ---------------------------------------------------------------------------------------------

if (!only || only === 'drives') {
  const DRIVES = 1500, SECONDS = 40, R = dice(1)
  const starts = roads.flatMap(({ pts }) => { const out = []; for (let i = 0; i + 3 < pts.length; i += 2) out.push([(pts[i] + pts[i + 2]) / 2, (pts[i + 1] + pts[i + 3]) / 2, Math.atan2(pts[i + 2] - pts[i], pts[i + 1] - pts[i + 3])]); return out })
    .filter(([x, z]) => x > bounds.x0 && x < bounds.x1 && z > bounds.z0 && z < bounds.z1 && !collision.circle(x, z, 1.5))
  const crossed = (ax, az, bx, bz, cx, cz, dx, dz) => ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) * ((bx - ax) * (dz - az) - (bz - az) * (dx - ax)) < 0 && ((dx - cx) * (az - cz) - (dz - cz) * (ax - cx)) * ((dx - cx) * (bz - cz) - (dz - cz) * (bx - cx)) < 0
  let trapped = 0, through = 0, deepest = 0, hits = 0, longest = 0, still = 0, metres = 0
  const kinds = {}, began = performance.now()
  for (let k = 0; k < DRIVES; k++) {
    const [x, z, along] = starts[Math.floor(R() * starts.length)], v = new Vehicle(collision, bounds)
    v.teleport(x, z, along + (R() - 0.5) * 2)
    let steer = 0, was = { x, z }, mark = { x, z, i: 0 }
    for (let i = 0; i < SECONDS * 60; i++) {
      if (i % 45 === 0) steer = Math.round(R() * 2.6 - 1.3)
      v.step(1 / 60, { throttle: R() < 0.98 ? 1 : -1, steer, brake: false })
      metres += Math.abs(v.speed) / 60
      if (i % 6 === 0) {
        for (const end of [0.65, -0.65]) deepest = Math.max(deepest, collision.circle(v.x + Math.sin(v.heading) * end, v.z - Math.cos(v.heading) * end, 0.75)?.depth ?? 0)
        if (k % 10 === 0) for (const [ax, az, bx, bz] of walls) if (Math.abs(ax - v.x) + Math.abs(az - v.z) < 200 && crossed(was.x, was.z, v.x, v.z, ax, az, bx, bz)) through++
        was = { x: v.x, z: v.z }
      }
      if (Math.hypot(v.x - mark.x, v.z - mark.z) > 1) { if (i - mark.i > 300) still++; mark = { x: v.x, z: v.z, i } }
      longest = Math.max(longest, (i - mark.i) / 60)
    }
    hits += v.collisions
    kinds[v.lastHit ?? 'nothing'] = (kinds[v.lastHit ?? 'nothing'] ?? 0) + 1
    // Wherever the random driver ends up, a player has to be able to leave.
    let far = 0
    for (const [throttle, steer] of [[-1, 0], [-1, 1], [-1, -1], [1, 1], [1, -1], [1, 0]]) {
      const w = new Vehicle(collision, bounds)
      w.teleport(v.x, v.z, v.heading)
      for (let i = 0; i < 240; i++) w.step(1 / 60, { throttle, steer, brake: false })
      far = Math.max(far, Math.hypot(w.x - v.x, w.z - v.z))
    }
    if (far < 1.5) { trapped++; console.log(`      trapped by ${v.lastHit} at ${v.x.toFixed(1)}, ${v.z.toFixed(1)}`) }
  }
  console.log(`      ${(metres / 1000).toFixed(0)} km driven, ${hits} collisions, last hit ${JSON.stringify(kinds)}, ${still} stops over 5 s, longest ${longest.toFixed(1)} s, ${(((performance.now() - began) * 1000) / (DRIVES * (SECONDS * 60 + 1440))).toFixed(1)} us a step`)
  check(trapped === 0, `${trapped} of ${DRIVES} random drives end stuck`)
  check(through === 0 && deepest < 0.1, `${through} walls driven through, deepest overlap ${(deepest * 100).toFixed(0)} cm`)
}

// --- Over the bridges ------------------------------------------------------------------------------------------------

if (!only || only === 'bridges') {
  const RAISED = 0.25, RUN_UP = 45, SPEED = 9
  // Every lane once in each direction it may be driven, carried on along the straightest street at both ends.
  const lanes = roads.flatMap(({ from, to, oneway, half, pts }) => {
    const points = Array.from({ length: pts.length / 2 }, (_, i) => [pts[i * 2], pts[i * 2 + 1]]), lane = { from, to, side: oneway ? 0 : half / 2, points }
    return oneway ? [lane] : [lane, { ...lane, from: to, to: from, points: [...points].reverse() }]
  })
  const bearing = ([ax, az], [bx, bz]) => Math.atan2(bx - ax, az - bz), turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
  const long = (points) => points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0)
  /** Points every half metre along a line. */
  const walk = (points) => points.slice(1).flatMap((b, i) => { const a = points[i], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2)); return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]) })
  const extend = (lane, forward) => {
    let end = lane, extra = []
    while (long(extra) < RUN_UP) {
      const tip = forward ? bearing(...end.points.slice(-2)) : bearing(...end.points.slice(0, 2))
      const next = lanes.filter((l) => (forward ? l.from === end.to && l.to !== end.from : l.to === end.from && l.from !== end.to))
        .map((l) => [turn(tip, forward ? bearing(...l.points.slice(0, 2)) : bearing(...l.points.slice(-2))), l]).sort((a, b) => a[0] - b[0])[0]
      if (!next || next[0] > 0.6) break
      end = next[1]
      extra = forward ? [...extra, ...end.points] : [...end.points, ...extra]
    }
    return extra
  }
  let crossings = 0, highest = 0, bumps = 0, steepest = 0, sharpest = 0, slowest = Infinity
  for (const lane of lanes) {
    const top = Math.max(...walk(lane.points).map(([x, z]) => fields.rise(x, z)))
    if (top < RAISED) continue
    crossings++
    highest = Math.max(highest, top)
    const centre = walk([...extend(lane, false), ...lane.points, ...extend(lane, true)])
    const kept = centre.map(([x, z], i) => { const h = bearing(centre[Math.max(0, i - 4)], centre[Math.min(centre.length - 1, i + 4)]); return [x - Math.cos(h) * lane.side, z - Math.sin(h) * lane.side] }) // keep left
    const up = kept.map(([x, z]) => fields.rise(x, z) > 0), line = kept.slice(Math.max(0, up.indexOf(true) - RUN_UP * 2), up.lastIndexOf(true) + 20)
    const v = new Vehicle(collision, bounds)
    v.teleport(...line[2], bearing(line[2], line[8]))
    let at = 2, was = null, grade = null, rolling = false, worst = 0
    for (let i = 0; i < 600 + line.length * 4 && at < line.length - 12; i++) {
      const away = (i) => Math.hypot(line[i][0] - v.x, line[i][1] - v.z)
      for (let i = at + 1; i < Math.min(line.length, at + 8); i++) if (away(i) <= away(at)) at = i
      const aim = line[Math.min(line.length - 1, at + 14)], off = bearing([v.x, v.z], aim) - v.heading, curve = Math.atan((4 * Math.sin(off)) / 7) / (0.6 / (1 + v.speed / 5))
      v.step(1 / 60, { throttle: v.speed < SPEED ? 1 : 0, steer: Math.max(-1, Math.min(1, curve)), brake: false })
      rolling ||= v.speed > SPEED - 1
      if (rolling) slowest = Math.min(slowest, v.speed)
      // The street under the wheels, read every quarter of a metre: how steep, and how suddenly that changes.
      const y = fields.rise(v.x, v.z) + fields.height(v.x, v.z)
      if (!was || Math.hypot(v.x - was.x, v.z - was.z) >= 0.25) {
        if (was) {
          const now = (y - was.y) / Math.hypot(v.x - was.x, v.z - was.z)
          steepest = Math.max(steepest, Math.abs(now))
          if (grade !== null) worst = Math.max(worst, Math.abs(now - grade))
          grade = now
        }
        was = { x: v.x, z: v.z, y }
      }
    }
    sharpest = Math.max(sharpest, worst)
    if (v.collisions || at < line.length - 12) { bumps++; console.log(`      ${v.lastHit ? `hit ${v.lastHit}` : 'never arrived'} at ${v.x.toFixed(1)}, ${v.z.toFixed(1)}, crossing from ${lane.points[0].map((c) => c.toFixed(0))} to ${lane.points.at(-1).map((c) => c.toFixed(0))}`) }
  }
  check(crossings > 0 && bumps === 0, `${crossings} lanes over raised decks up to ${highest.toFixed(2)} m, ${bumps} of them with something in the way`)
  check(slowest > SPEED - 1.5, `never slower than ${slowest.toFixed(1)} m/s once rolling`)
  check(steepest < 0.12 && sharpest < 0.06, `steepest ${(steepest * 100).toFixed(1)}%, sharpest change of slope ${(sharpest * 100).toFixed(1)}% in 25 cm`)
}
if (failures.length) { console.error(`\n${failures.length} check(s) failed`); process.exit(1) }
process.exit(0)
