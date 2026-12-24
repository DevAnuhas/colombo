/** The Bajaj three-wheeler, nose towards -z, wheels on y = 0. Dimensions follow the real one: 2.63 x 1.30 x 1.71 m. */
import { CanvasTexture, Color, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type IUniform } from 'three'
import { contactShade, Model, modelMaterial, rounded, type Finish } from '../world/model'

type P3 = [number, number, number]
const WHEEL_RADIUS = 0.215
const PAINT: Finish = { color: '#ffffff', rough: 0.26, paint: true }
const CANVAS: Finish = { color: '#1d1e21', rough: 0.86 }
const STEEL: Finish = { color: '#c6cacc', rough: 0.24, metal: 0.9 }
const FRAME: Finish = { color: '#17181a', rough: 0.45, metal: 0.3 }
const RUBBER: Finish = { color: '#121213', rough: 0.92 }
const GLASS: Finish = { color: '#8fa9ad', rough: 0.05, metal: 0.75 }
const SEAT: Finish = { color: '#5a1f1c', rough: 0.55 }
const YELLOW: Finish = { color: '#f2b91c', rough: 0.35 }

function arch(z: number, edge: number, crown: number, half: number, bits = 9): P3[] {
  return Array.from({ length: bits }, (_, i) => {
    const t = (i / (bits - 1)) * 2 - 1
    return [t * half, edge + (crown - edge) * (1 - Math.abs(t) ** 2.6), z] as P3
  })
}

/**
 * What is under a point: how far a bridge lifts the street, and how much higher the ground is than the street. `near` is
 * how high the thing itself is: on a flyover it stands on the deck, below one on the street.
 */
export interface Ground { rise(x: number, z: number, near: number | undefined): number; height(x: number, z: number, near: number | undefined): number }

/** How far forward the front panels stand, how far the nose stands out from them, and how wide they are, by height. */
const COWL: [y: number, z: number, nose: number, wide: number][] = [
  [0.34, -0.8, 0.02, 0.9], [0.44, -0.85, 0.05, 0.95], [0.53, -0.89, 0.085, 0.98], [0.64, -0.92, 0.11, 1], [0.76, -0.93, 0.12, 1], [0.86, -0.915, 0.115, 1], [0.93, -0.88, 0.09, 0.99], [0.985, -0.82, 0.05, 0.975], [1.02, -0.735, 0.012, 0.96],
]
/** Flat front panels that wrap round to the sides, with a raised nose down the middle that carries the headlamp. */
function cowl(m: Model) {
  const wing = (s: number) => COWL.map(([y, z, , w]) => [[0.15, 0], [0.27, 0.012], [0.38, 0.045], [0.455, 0.105], [0.5, 0.19], [0.52, 0.3], [0.525, -0.4 - z]].map(([x, back]) => [s * x * (x > 0.2 ? w : 1), y, z + back] as P3))
  const nose = COWL.slice(2).map(([y, z, out]) => [[-0.15, 0], [-0.142, 0.55], [-0.112, 0.86], [-0.06, 0.98], [0, 1], [0.06, 0.98], [0.112, 0.86], [0.142, 0.55], [0.15, 0]].map(([x, k]) => [x, y, z - out * k] as P3))
  const flip = (rows: P3[][]) => rows.map((row) => [...row].reverse())
  const lining = (rows: P3[][]) => rows.map((row) => row.map(([x, y, z]) => [x * 0.97, y, z + 0.015] as P3))
  for (const [rows, mirrored] of [[wing(1), true], [wing(-1), false], [nose, true]] as const) {
    m.loft(mirrored ? flip(rows) : rows, PAINT, { closed: false, caps: false })
    m.loft(mirrored ? lining(rows) : flip(lining(rows)), FRAME, { closed: false, caps: false })
  }
  // Scuttle: closes the top back to the foot of the windscreen.
  const rim = [...wing(-1).at(-1)!].reverse().concat(nose.at(-1)!.slice(1, -1), wing(1).at(-1)!)
  m.loft([rim.map(([x, , z]) => [x * 0.98, 1.032, Math.max(z, -0.63)] as P3), rim], PAINT, { closed: false, caps: false, smooth: false })
  m.box([0.34, 0.24, 0.02], [0, 0.45, -0.77], FRAME)
  // Headlamp: chrome bezel, fluted lens, and the bulb behind it.
  const at = 0.765, z = -1.05
  m.cylinder(0.112, 0.125, 0.06, [0, at, z + 0.015], FRAME, [-Math.PI / 2, 0, 0], 26)
  m.add(m.torus(0.104, 0.015, 8, 30), STEEL, [0, at, z - 0.016])
  m.cylinder(0.098, 0.098, 0.012, [0, at, z - 0.014], STEEL, [-Math.PI / 2, 0, 0], 26)
  m.ball(0.097, [0, at, z - 0.012], { color: '#c3cfd2', rough: 0.07, metal: 0.72 }, [1, 1, 0.34], 22)
  m.ball(0.036, [0, at, z - 0.028], { color: '#fff3d6', rough: 0.12, glow: 1 }, [1, 1, 0.6], 12)
  for (const x of [-0.06, -0.03, 0.03, 0.06]) m.box([0.003, 2 * Math.sqrt(0.0081 - x * x) - 0.02, 0.004], [x, at, z - 0.045 + Math.abs(x) * 0.16], STEEL)
  m.box([0.36, 0.1, 0.014], [0, 0.575, -1.008], { color: '#f4f4ee', rough: 0.5 })
  for (const s of [-1, 1]) {
    // Turn signals in dark housings, and the intake slots under the windscreen.
    m.box([0.1, 0.062, 0.05], [s * 0.36, 0.8, -0.885], FRAME, [0, s * -0.36, 0]).box([0.082, 0.046, 0.05], [s * 0.361, 0.8, -0.894], { color: '#ff8a1c', rough: 0.2, glow: 3 }, [0, s * -0.36, 0])
    for (let k = 0; k < 3; k++) m.box([0.16 - k * 0.012, 0.01, 0.03], [s * 0.255, 0.945 - k * 0.026, -0.868 - k * 0.012], FRAME, [0, s * -0.12, 0])
  }
}

/** Fork and mudguard, which turn with the front wheel. `at` is the hub. */
export function tukFork(m = new Model(), at: P3 = [0, 0, 0]) {
  const [x, y, z] = at
  const guard = Array.from({ length: 13 }, (_, i) => {
    const a = Math.PI * (0.03 + (i / 12) * 0.83), rise = Math.sin(a), run = -Math.cos(a), r = 0.258 + (i === 0 ? 0.012 : 0)
    return [[-0.088, 0.2], [-0.094, 0.235], [-0.082, 0.262], [-0.045, 0.276], [0, 0.28], [0.045, 0.276], [0.082, 0.262], [0.094, 0.235], [0.088, 0.2]].map(([px, k]) => [x + px, y + rise * (k + r - 0.258), z + run * (k + r - 0.258)] as P3)
  })
  m.loft(guard.map((row) => [...row].reverse()), PAINT, { closed: false, caps: false })
  m.loft(guard.map((row) => row.map(([px, py, pz]) => [x + (px - x) * 0.93, y + (py - y) * 0.975, z + (pz - z) * 0.975] as P3)), FRAME, { closed: false, caps: false })
  for (const s of [-1, 1]) m.tube([[x + s * 0.112, y, z], [x + s * 0.112, y + 0.2, z + 0.03], [x + s * 0.09, y + 0.34, z + 0.07]], 0.017, FRAME, 7).cylinder(0.03, 0.03, 0.02, [x + s * 0.115, y, z], STEEL, [0, 0, Math.PI / 2], 10)
  m.cylinder(0.045, 0.045, 0.24, [x, y + 0.36, z + 0.09], FRAME, [0.2, 0, 0], 10)
  return m
}

/** Everything that leans with the body. */
export function tukBody(coarse = false, occupied = true) {
  const m = new Model(coarse)
  // Tub: floor pan, then rear quarters that close around the passenger bench.
  m.loft([[-0.42, 1.02, 0.36], [-0.3, 1.18, 0.36], [0.36, 1.2, 0.36], [0.44, 1.24, 0.36]].map(([z, w, y]) => rounded(w, 0.25, y, z, 0.05)), PAINT)
  m.loft([[0.36, 1.18, 0.62, 0.05], [0.44, 1.24, 0.9, 0.09], [0.85, 1.27, 0.94, 0.12], [1.16, 1.22, 0.93, 0.14], [1.29, 1.08, 0.86, 0.16]].map(([z, w, y, r]) => rounded(w, 0.29, y, z, r, 4)), PAINT)
  cowl(m)
  m.box([0.9, 0.05, 0.3], [0, 1.0, -0.48], FRAME, [-0.12, 0, 0]) // dash
  for (const s of [-1, 1]) m.box([0.02, 0.05, 0.62], [s * 0.627, 0.66, 0.79], YELLOW, [0, s * 0.03, 0]).box([0.014, 0.03, 0.8], [s * 0.612, 0.33, 0.02], STEEL)

  // Canvas hood on hoops: rises from the windscreen rail, runs flat, then rolls down the back.
  const hood = [[-0.5, 1.6, 1.64, 0.55], [-0.42, 1.62, 1.73, 0.6], [-0.1, 1.63, 1.765, 0.625], [0.35, 1.63, 1.775, 0.635], [0.8, 1.62, 1.765, 0.635], [1.08, 1.58, 1.71, 0.625], [1.2, 1.48, 1.58, 0.61], [1.26, 1.3, 1.38, 0.6]]
  m.loft(hood.map(([z, e, c, h]) => arch(z, e, c, h)).reverse(), CANVAS, { closed: false, caps: false })
  m.loft(hood.map(([z, e, c, h]) => arch(z, e - 0.02, c - 0.02, h - 0.01)), { color: '#3a3836', rough: 0.95 }, { closed: false, caps: false })
  for (const z of [-0.12, 0.35, 0.8]) m.tube(arch(z, 1.635, 1.782, 0.634, 7), 0.012, CANVAS, 5)
  for (const s of [-1, 1]) {
    // Rear quarter curtain with its stitched edge, then the tubular frame it hangs from.
    m.loft([[0.42, 0.92, 1.63], [0.8, 0.93, 1.63], [1.12, 0.92, 1.57], [1.24, 0.88, 1.34]].map(([z, y0, y1]) => [[s * 0.617, y0, z], [s * 0.632, (y0 + y1) / 2, z], [s * 0.63, y1, z]] as P3[]), CANVAS, { closed: false, caps: false })
    m.loft([[0.42, 0.92, 1.63], [0.8, 0.93, 1.63], [1.12, 0.92, 1.57], [1.24, 0.88, 1.34]].map(([z, y0, y1]) => [[s * 0.607, y1, z], [s * 0.62, (y0 + y1) / 2, z], [s * 0.605, y0, z]] as P3[]), CANVAS, { closed: false, caps: false })
    m.tube([[s * 0.47, 0.98, -0.66], [s * 0.53, 1.3, -0.56], [s * 0.57, 1.62, -0.46], [s * 0.615, 1.65, -0.1], [s * 0.625, 1.65, 0.42]], 0.021, FRAME, 7, 16)
    m.tube([[s * 0.59, 0.34, 0.4], [s * 0.61, 0.95, 0.4], [s * 0.625, 1.63, 0.41]], 0.02, FRAME, 7)
    m.tube([[s * 0.61, 0.98, 0.42], [s * 0.6, 0.86, 0.1], [s * 0.57, 0.8, -0.16], [s * 0.55, 0.36, -0.2]], 0.014, STEEL, 6, 14)
    // Mirror on a stalk.
    m.tube([[s * 0.52, 1.12, -0.62], [s * 0.66, 1.2, -0.7], [s * 0.72, 1.26, -0.7]], 0.009, FRAME, 5)
    m.box([0.15, 0.1, 0.025], [s * 0.77, 1.28, -0.7], FRAME).box([0.13, 0.085, 0.006], [s * 0.77, 1.28, -0.686], STEEL)
    // Mudguards flare out over the rear wheels.
    const guard = Array.from({ length: 9 }, (_, i) => { const a = Math.PI * (0.02 + (i / 8) * 0.96), y = 0.215 + Math.sin(a) * 0.285, z = 0.82 - Math.cos(a) * 0.285; return [[s * 0.5, y, z], [s * 0.665, y - 0.004, z], [s * 0.68, y - 0.03, z]] as P3[] })
    m.loft(s < 0 ? guard : guard.map((r) => [...r].reverse()), PAINT, { closed: false, caps: false })
    m.box([0.15, 0.17, 0.012], [s * 0.56, 0.2, 1.14], RUBBER)
    // Tail cluster: brake, turn, reverse.
    m.box([0.15, 0.2, 0.05], [s * 0.45, 0.72, 1.275], FRAME)
    m.cylinder(0.052, 0.052, 0.03, [s * 0.45, 0.765, 1.305], { color: '#c8160c', rough: 0.2, glow: 2 }, [Math.PI / 2, 0, 0], 16)
    m.cylinder(0.04, 0.04, 0.03, [s * 0.45, 0.67, 1.305], { color: '#ff8a1c', rough: 0.2, glow: 3 }, [Math.PI / 2, 0, 0], 14)
  }

  // Windscreen, split wiper, sun strip.
  m.box([1.0, 0.6, 0.014], [0, 1.31, -0.56], GLASS, [0.29, 0, 0])
  m.box([1.04, 0.035, 0.035], [0, 1.02, -0.655], FRAME).box([1.1, 0.04, 0.04], [0, 1.61, -0.47], FRAME)
  m.box([0.98, 0.1, 0.018], [0, 1.545, -0.497], { color: '#0f5c34', rough: 0.5 }, [0.29, 0, 0])
  m.tube([[0.1, 1.04, -0.665], [-0.12, 1.26, -0.6]], 0.007, FRAME, 4)

  // Back: window in the canvas, engine lid with louvres, bumper hoop.
  m.box([1.16, 0.5, 0.014], [0, 1.12, 1.262], CANVAS)
  m.box([0.72, 0.26, 0.012], [0, 1.17, 1.273], { color: '#5d6a6c', rough: 0.12, metal: 0.5 })
  m.box([0.62, 0.34, 0.02], [0, 0.53, 1.29], PAINT)
  for (let i = 0; i < 5; i++) m.box([0.44, 0.014, 0.016], [0, 0.44 + i * 0.032, 1.304], FRAME)
  m.tube([[-0.56, 0.36, 1.2], [-0.5, 0.34, 1.37], [0, 0.34, 1.4], [0.5, 0.34, 1.37], [0.56, 0.36, 1.2]], 0.021, STEEL, 8, 24)
  m.cylinder(0.025, 0.025, 0.22, [0.3, 0.24, 1.26], { color: '#6f6a64', rough: 0.5, metal: 0.8 }, [Math.PI / 2, 0, 0], 8)

  // Cabin.
  m.box([1.08, 0.15, 0.44], [0, 0.57, 0.74], SEAT).box([1.08, 0.46, 0.1], [0, 0.88, 1.0], SEAT, [0.14, 0, 0])
  m.box([0.5, 0.12, 0.34], [0, 0.6, 0.02], SEAT).box([0.5, 0.24, 0.06], [0, 0.76, 0.2], SEAT).box([0.42, 0.3, 0.3], [0, 0.42, 0.02], FRAME)
  m.tube([[-0.34, 0.99, -0.42], [-0.18, 1.02, -0.5], [0.18, 1.02, -0.5], [0.34, 0.99, -0.42]], 0.016, FRAME, 6)
  m.tube([[0, 1.02, -0.5], [0, 0.6, -0.72]], 0.024, FRAME, 6)
  if (occupied) {
    const SHIRT: Finish = { color: '#dfe5ea', rough: 0.85 }, SKIN: Finish = { color: '#5b3522', rough: 0.62 }, SARONG: Finish = { color: '#33415c', rough: 0.9 }
    m.loft([[0.67, 0.34, 0.24], [0.84, 0.36, 0.23], [1.04, 0.41, 0.21], [1.13, 0.36, 0.17], [1.17, 0.14, 0.12]].map(([y, w, d]) => rounded(w, -d / 2, d / 2, 0, 0.09, 4).map(([x, k]) => [x, y, 0.04 - k + (y - 0.67) * 0.1] as P3)), SHIRT)
    m.cylinder(0.05, 0.055, 0.1, [0, 1.2, 0.08], SKIN).ball(0.098, [0, 1.33, 0.075], SKIN, [0.92, 1.16, 1], 14).ball(0.102, [0, 1.365, 0.092], { color: '#15110f', rough: 0.8 }, [0.95, 1.0, 1], 14)
    for (const s of [-1, 1]) {
      m.tube([[s * 0.19, 1.08, 0.07], [s * 0.29, 0.92, -0.08], [s * 0.28, 0.93, -0.18]], 0.045, SHIRT, 7).tube([[s * 0.28, 0.93, -0.16], [s * 0.3, 0.99, -0.42]], 0.032, SKIN, 7)
      m.tube([[s * 0.1, 0.68, 0.0], [s * 0.15, 0.68, -0.34], [s * 0.14, 0.36, -0.42]], 0.07, SARONG, 7)
    }
  }
  return m
}

export function tukWheel(m = new Model(), at: P3 = [0, 0, 0]) {
  m.add(m.torus(WHEEL_RADIUS - 0.055, 0.055, 9, 22), RUBBER, at, [0, Math.PI / 2, 0])
  m.cylinder(0.115, 0.115, 0.075, at, { color: '#d8d9d6', rough: 0.35, metal: 0.5 }, [0, 0, Math.PI / 2], 16)
  m.cylinder(0.04, 0.05, 0.1, at, FRAME, [0, 0, Math.PI / 2], 10)
  for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283; m.box([0.079, 0.032, 0.032], [at[0], at[1] + Math.sin(a) * 0.075, at[2] + Math.cos(a) * 0.075], FRAME) }
  return m
}

/** Number plate and the painted slogan every three-wheeler seems to carry. */
function lettering() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 384
  const g = canvas.getContext('2d')!
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const [y, plate] of [[0, '#f0c51f'], [256, '#f2f1ea']] as const) { // yellow behind, white in front
    g.fillStyle = plate
    g.fillRect(0, y, 512, 128)
    g.strokeStyle = g.fillStyle = '#141414'
    g.lineWidth = 6
    g.strokeRect(8, y + 8, 496, 112)
    g.font = '800 82px Arial, sans-serif'
    g.fillText('WP ABC-0000', 256, y + 68, 470)
  }
  g.fillStyle = '#f2b91c'
  g.font = 'italic 800 74px Georgia, serif'
  g.fillText('Ceylon Express', 256, 196, 490)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function createTukTuk(color = '#cb241f', occupied = true, passenger = false) {
  const root = new Group(), body = new Group(), brake: IUniform<number> = { value: 0 }
  const material = modelMaterial(brake), shell = tukBody(false, occupied)
  const tinted = new MeshStandardMaterial({ map: lettering(), emissive: '#646464', roughness: 0.5, transparent: true, alphaTest: 0.4 })
  tinted.emissiveMap = tinted.map
  const solid = (geometry: ReturnType<Model['build']>, parent: Group) => {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
  }
  const label = (v0: number, v1: number, w: number, h: number, y: number, z: number, ahead = false) => {
    const g = new PlaneGeometry(w, h), uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * (v1 - v0))
    const mesh = new Mesh(g, tinted)
    mesh.position.set(0, y, z)
    if (ahead) mesh.rotation.y = Math.PI
    body.add(mesh)
  }
  // The player's own colour is baked in: there is no instance colour outside the traffic.
  const painted = (geometry: ReturnType<Model['build']>) => {
    const tint = new Color(color)
    const { tone, finish } = geometry.attributes
    for (let i = 0; i < tone.count; i++) if (finish.getW(i) > 0.5) tone.setXYZ(i, tint.r, tint.g, tint.b)
    return geometry
  }
  if (passenger) {
    const shirt = { color:'#dba23b' }, skin = { color:'#995431' }
    shell.ball(0.21,[-0.22,0.95,0.76],shirt,[1,1.47,0.63])
    shell.ball(0.128,[-0.22,1.36,0.74],skin,[0.94,1.24,1])
    shell.ball(0.134,[-0.22,1.412,0.76],FRAME,[0.95,1.06,1])
    for (const side of [-1,1]) {
      const x = -0.22 + side*0.18
      shell.tube([[x,1.11,0.78],[x+side*0.055,0.88,0.65],[x,0.83,0.41]],0.05,skin)
      shell.tube([[x,0.73,0.8],[x,0.74,0.36],[x,0.41,0.3]],0.08,FRAME)
    }
  }
  solid(painted(shell.build()), body)
  label(2 / 3, 1, 0.46, 0.115, 0.645, 1.312)
  label(1 / 3, 2 / 3, 0.86, 0.2, 0.955, 1.272)
  label(0, 1 / 3, 0.34, 0.088, 0.575, -1.017, true)

  const wheel = (x: number, z: number) => {
    const pivot = new Group(), spin = new Group()
    solid(tukWheel().build(), spin)
    pivot.position.set(x, WHEEL_RADIUS, z)
    pivot.add(spin)
    root.add(pivot)
    return { pivot, spin }
  }
  const front = wheel(0, -1.0)
  solid(painted(tukFork().build()), front.pivot)
  const rear = [wheel(-0.575, 0.82), wheel(0.575, 0.82)]
  const shade = contactShade(), patch = new Mesh(shade.geometry, shade.material)
  patch.scale.set(1.0, 1, 1.62)
  root.add(body, patch)

  // Springs: the body rolls out of turns, squats and dives, and bobs over kerbs.
  const spring = (stiffness: number, damping: number) => { let x = 0, v = 0; return (target: number, dt: number) => { for (let t = dt; t > 0; t -= 1 / 120) { const h = Math.min(t, 1 / 120); v += ((target - x) * stiffness - v * damping) * h; x += v * h } return x } }
  const settle = () => ({ roll: spring(70, 9), dive: spring(80, 10), heave: spring(160, 14), lastSpeed: 0, push: 0, time: 0 })
  let ride = settle()

  return {
    root,
    /** Forget the ride so far, as if newly built. */
    rest() {
      ride = settle()
      brake.value = 0
      for (const { spin } of [front, ...rear]) spin.rotation.x = 0
    },
    pose(s: { x: number; y?: number; z: number; heading: number; speed: number; steer: number; braking: boolean }, ground: Ground, dt: number) {
      const time = (ride.time += dt)
      const fx = Math.sin(s.heading), fz = -Math.cos(s.heading)
      const wheels = [[s.x + fx, s.z + fz], [s.x - fx * 0.82 + fz * 0.57, s.z - fz * 0.82 - fx * 0.57], [s.x - fx * 0.82 - fz * 0.57, s.z - fz * 0.82 + fx * 0.57]]
      // The street carries the whole vehicle, tilted on the way up a bridge; kerbs move the wheels and work the springs.
      const [ahead, port, starboard] = wheels.map(([x, z]) => ground.rise(x, z, s.y)), [nose, left, right] = wheels.map(([x, z]) => ground.height(x, z, s.y))
      root.position.set(s.x, ahead * 0.45 + (port + starboard) * 0.275, s.z)
      root.rotation.set(Math.atan2(ahead - (port + starboard) / 2, 1.82), -s.heading, Math.atan2(starboard - port, 1.14), 'YXZ')
      front.pivot.rotation.y = -s.steer
      front.pivot.position.y = WHEEL_RADIUS + nose
      rear[0].pivot.position.y = WHEEL_RADIUS + left
      rear[1].pivot.position.y = WHEEL_RADIUS + right
      for (const { spin } of [front, ...rear]) spin.rotation.x -= (s.speed / WHEEL_RADIUS) * dt
      if (dt > 0) ride.push += ((s.speed - ride.lastSpeed) / dt - ride.push) * Math.min(1, dt * 10)
      ride.lastSpeed = s.speed
      const lean = Math.max(-0.12, Math.min(0.12, s.speed * s.speed * Math.tan(s.steer) * 0.011))
      body.rotation.z = ride.roll(lean + Math.atan2(right - left, 1.15), dt)
      body.rotation.x = ride.dive(Math.max(-0.05, Math.min(0.05, ride.push * 0.0085)) + Math.atan2(nose - (left + right) / 2, 1.82), dt)
      const idle = Math.sin(time * 74) * 0.0014 + (Math.sin(time * 9.7) + Math.sin(time * 14.3)) * 0.0011 * Math.min(1, Math.abs(s.speed) / 5)
      body.position.y = ride.heave((nose + left + right) / 3, dt) + idle
      patch.position.y = (nose + left + right) / 3 + 0.014
      brake.value += ((s.braking ? 1 : 0) - brake.value) * Math.min(1, dt * 14)
    },
  }
}
