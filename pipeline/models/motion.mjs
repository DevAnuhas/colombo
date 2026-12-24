// Turns clips of Quaternius' Universal Animation Library into web/src/render/motion.json, for the people built by people.py.
// Every bone is stored as how far it has turned from the T-pose, in the app's own axes. That way one clip fits every body,
// and the game can bend an elbow to reach a handlebar without knowing whose elbow it is.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const sources = fileURLToPath(new URL('../../data/models/', import.meta.url))
const limbs = ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot', 'ball']
const bones = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', ...['l', 'r'].flatMap((s) => limbs.map((b) => `${b}_${s}`))] // as in dress.py
const parent = { spine_01: 'pelvis', spine_02: 'spine_01', spine_03: 'spine_02', neck_01: 'spine_03', Head: 'neck_01' }
for (const s of ['l', 'r'])
  for (const [child, over] of [['clavicle', 'spine_03'], ['upperarm', 'clavicle'], ['lowerarm', 'upperarm'], ['hand', 'lowerarm'], ['thigh', 'pelvis'], ['calf', 'thigh'], ['foot', 'calf'], ['ball', 'foot']])
    parent[`${child}_${s}`] = over.startsWith('spine') || over === 'pelvis' ? over : `${over}_${s}`
const rigify = { pelvis: 'hips', spine_01: 'spine.001', spine_02: 'spine.002', spine_03: 'spine.003', neck_01: 'neck', Head: 'head', clavicle: 'shoulder', upperarm: 'upper_arm', lowerarm: 'forearm', hand: 'hand', thigh: 'thigh', calf: 'shin', foot: 'foot', ball: 'toe' }
const first = (bone) => {
  const [, name, side] = /^(.*?)(?:_([lr]))?$/.exec(bone)
  return `DEF-${rigify[bone] ?? rigify[name]}${side && !rigify[bone] ? `.${side.toUpperCase()}` : ''}`
}

const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]
const inverse = ([x, y, z, w]) => [-x, -y, -z, w]
const add = (a, b) => a.map((v, i) => v + b[i]), minus = (a, b) => a.map((v, i) => v - b[i])
const turned = (q, v) => mul(mul(q, [...v, 0]), inverse(q)).slice(0, 3)
const unit = (v) => v.map((x) => x / Math.hypot(...v))
const mix = (a, b, t) => { const s = a.reduce((n, v, i) => n + v * b[i], 0) < 0 ? -1 : 1; return unit(a.map((v, i) => v * (1 - t) + b[i] * s * t)) }
/** The shortest turn from one direction to another. */
const between = (a, b) => { const [u, v] = [unit(a), unit(b)]; return unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0], 1 + u[0] * v[0] + u[1] * v[1] + u[2] * v[2]]) }

function open(file) {
  const raw = readFileSync(file)
  const glb = raw.readUInt32LE(0) === 0x46546c67, length = glb ? raw.readUInt32LE(12) : 0
  const gltf = JSON.parse(glb ? raw.subarray(20, 20 + length) : raw)
  const data = glb ? raw.subarray(28 + length) : readFileSync(join(dirname(file), gltf.buffers[0].uri))
  const read = (index) => {
    const { bufferView, byteOffset = 0, count, type, componentType } = gltf.accessors[index], view = gltf.bufferViews[bufferView], size = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type]
    if (componentType !== 5126) throw new Error(`${file}: expected floats`)
    const at = (view.byteOffset ?? 0) + byteOffset, stride = view.byteStride ?? size * 4
    return Array.from({ length: count }, (_, i) => Array.from({ length: size }, (_, k) => data.readFloatLE(at + i * stride + k * 4)))
  }
  const over = new Map(gltf.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])))
  const find = (name) => gltf.nodes.findIndex((n) => n.name === name)
  /** Where every bone is and how it is turned; `moved` replaces what a clip animates. */
  const stand = (names, moved = {}) => {
    const done = new Map()
    const world = (i) => {
      if (done.has(i)) return done.get(i)
      const { translation = [0, 0, 0], rotation = [0, 0, 0, 1] } = { ...gltf.nodes[i], ...moved[i] }
      const base = over.has(i) ? world(over.get(i)) : { at: [0, 0, 0], q: [0, 0, 0, 1] }
      const out = { at: add(base.at, turned(base.q, translation)), q: mul(base.q, rotation) }
      done.set(i, out)
      return out
    }
    return names.map((name) => {
      const i = find(name)
      if (i < 0) throw new Error(`${file} has no ${name}`)
      const { at: [x, y, z], q: [a, b, c, d] } = world(i)
      return { at: [-x, y, -z], q: [-a, b, -c, d] } // people face -z in the app
    })
  }
  const clip = (name) => {
    const { channels, samplers } = gltf.animations.find((a) => a.name === name)
    const tracks = channels.filter((c) => c.target.path !== 'scale').map(({ sampler, target }) => ({ ...target, times: read(samplers[sampler].input).flat(), values: read(samplers[sampler].output) }))
    const seconds = Math.max(...tracks.map((t) => t.times.at(-1)))
    const at = (time) => {
      const moved = {}
      for (const { node, path, times, values } of tracks) {
        const next = times.findIndex((t) => t > time), k = next < 0 ? times.length - 1 : Math.max(1, next) - 1, m = Math.min(k + 1, times.length - 1)
        const t = m === k ? 0 : Math.min(1, Math.max(0, (time - times[k]) / (times[m] - times[k])))
        ;(moved[node] ??= {})[path] = path === 'rotation' ? mix(values[k], values[m], t) : values[k].map((v, i) => v + (values[m][i] - v) * t)
      }
      return moved
    }
    return { seconds, at }
  }
  return { stand, clip }
}

const bodies = {}
for (const [who, file] of [['man', 'Regular_Male'], ['woman', 'Regular_Female']])
  bodies[who] = open(`${sources}people/Base Characters/Exports/Godot - UE/${file}_FullBody.gltf`).stand(bones).map((b) => b.at)
const at = Object.fromEntries(bones.map((b, i) => [b, i]))
const parents = bones.map((b) => at[parent[b]] ?? -1)

/** Where the bones of a body are, given how they are turned. */
function pose(rest, turns, root) {
  const out = [add(rest[0], root)]
  for (let i = 1; i < bones.length; i++) out[i] = add(out[parents[i]], turned(turns[parents[i]], minus(rest[i], rest[parents[i]])))
  return out
}

const libraries = [
  { file: 'ual1/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb', name: first },
  { file: 'ual2/Universal Animation Library 2 [Standard]/Unreal-Godot/UAL2_Standard.glb', name: (b) => b },
].map(({ file, name }) => {
  const library = open(sources + file), names = bones.map(name), rest = library.stand(names, library.clip('A_TPose').at(0))
  return { library, names, rest }
})
// name: [library, clip, frames]
const wanted = {
  idle: [0, 'Idle_Loop', 24],
  talk: [0, 'Idle_Talking_Loop', 36],
  fold: [1, 'Idle_FoldArms_Loop', 24],
  phone: [1, 'Idle_TalkingPhone_Loop', 30],
  walk: [0, 'Walk_Loop', 24],
  stroll: [0, 'Walk_Formal_Loop', 24],
  jog: [0, 'Jog_Fwd_Loop', 20],
  sprint: [0, 'Sprint_Loop', 18],
  air: [0, 'Jump_Loop', 16],
  sit: [0, 'Sitting_Idle_Loop', 16],
  chat: [0, 'Sitting_Talking_Loop', 36],
  drive: [0, 'Driving_Loop', 16],
}
const body = bodies.man
const clips = {}
for (const [name, [from, title, count]] of Object.entries(wanted)) {
  const { library, names, rest } = libraries[from], { seconds, at: when } = library.clip(title), gait = ['walk', 'stroll', 'jog', 'sprint'].includes(name)
  const ratio = body[at.thigh_l][1] / rest[at.thigh_l].at[1]
  // The two T-poses do not hold their limbs quite the same way.
  const fix = bones.map((bone, i) => {
    const child = bones.findIndex((b, k) => parents[k] === i && /arm|hand|calf|foot/.test(b))
    return child < 0 || i < 6 ? [0, 0, 0, 1] : between(minus(body[child], body[i]), minus(rest[child].at, rest[i].at))
  })
  const raw = (t) => {
    const now = library.stand(names, when(t * seconds))
    return { turns: now.map((b, i) => mul(mul(b.q, inverse(rest[i].q)), fix[i])), root: minus(now[0].at, rest[0].at).map((v) => v * ratio) }
  }
  // Heroes stand with their legs apart. People waiting for a bus do not: swing each leg in until the foot is under the hip.
  const swing = { l: [0, 0, 0, 1], r: [0, 0, 0, 1] }
  if (['idle', 'talk', 'fold', 'phone'].includes(name)) {
    const { turns, root } = raw(0), p = pose(body, turns, root)
    for (const s of ['l', 'r']) {
      const way = minus(p[at[`foot_${s}`]], p[at[`thigh_${s}`]])
      swing[s] = between(way, [0, way[1], way[2] * 0.45])
    }
  }
  const frame = (t) => {
    const out = raw(t)
    for (const s of ['l', 'r']) for (const bone of ['thigh', 'calf']) out.turns[at[`${bone}_${s}`]] = mul(swing[s], out.turns[at[`${bone}_${s}`]])
    return out
  }
  // The lowest point of either foot, closely enough to see it touch the ground.
  const steps = Math.round(seconds * 120)
  const soles = Array.from({ length: steps }, (_, k) => {
    const { turns, root } = frame(k / steps), p = pose(body, turns, root)
    return ['l', 'r'].map((s) => {
      const foot = at[`foot_${s}`], ball = at[`ball_${s}`]
      return [add(p[foot], turned(turns[foot], [0, -body[foot][1], 0.045])), add(p[ball], turned(turns[ball], [0, -body[ball][1], 0])), add(p[ball], turned(turns[ball], [0, -body[ball][1], -0.06]))]
    })
  })
  const floor = Math.min(...soles.flat(2).map((p) => p[1]))
  let speed = 0, start = 0
  if (gait) {
    // How fast the ground goes by under the foot that carries the weight: the lower one, near the middle of its step.
    const seen = []
    for (let k = 0; k < steps; k++) {
      const low = (foot) => Math.min(...foot.map((p) => p[1])), s = low(soles[k][0]) < low(soles[k][1]) ? 0 : 1, next = soles[(k + 1) % steps][s]
      if (low(soles[k][s]) > floor + 0.03) continue
      const part = soles[k][s].reduce((best, p, i, all) => (p[1] < all[best][1] ? i : best), 0)
      seen.push(((next[part][2] - soles[k][s][part][2]) * steps) / seconds)
    }
    seen.sort((a, b) => a - b)
    speed = seen[seen.length >> 1]
    // Every gait starts with the right foot furthest ahead of the left, so that one can turn into another.
    const ahead = soles.map(([l, r]) => r[1][2] - l[1][2])
    start = ahead.indexOf(Math.min(...ahead)) / steps
  }
  const frames = Array.from({ length: count }, (_, k) => frame((k / count + start) % 1))
  if (!['air', 'sit', 'chat', 'drive'].includes(name)) for (const f of frames) f.root[1] -= floor
  const data = new Int16Array(count * (3 + bones.length * 4))
  frames.forEach(({ turns, root }, k) => data.set([...root.map((v) => Math.round(v * 1e4)), ...turns.flat().map((v) => Math.round(v * 32767))], (k * data.length) / count))
  clips[name] = { frames: count, seconds: +seconds.toFixed(3), ...(gait && { speed: +speed.toFixed(3) }), data: Buffer.from(data.buffer).toString('base64') }
  console.log(name.padEnd(7), title.padEnd(22), `${count} frames, ${seconds.toFixed(2)} s, floor ${floor.toFixed(3)}, hips ${frames[0].root.map((v) => v.toFixed(2))}`, gait ? `${speed.toFixed(2)} m/s` : '')
  if (process.argv.includes('--fix')) console.log(fix.map((q, i) => `${bones[i]} ${((2 * Math.acos(Math.min(1, q[3])) * 180) / Math.PI).toFixed(0)}`).join(', '))
}
const file = fileURLToPath(new URL('../../web/src/render/motion.json', import.meta.url))
const text = JSON.stringify({ bones, parents, bodies: Object.fromEntries(Object.entries(bodies).map(([who, joints]) => [who, joints.flat().map((v) => +v.toFixed(4))])), clips })
writeFileSync(file, `${text}\n`)
console.log(`SHIP motion ${(text.length / 1024).toFixed(0)} KB`)
