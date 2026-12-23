/** Small multi-material models baked into one geometry: colour and finish live on the vertices, so one draw call is enough. */
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, Matrix4, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
  type IUniform,
} from 'three'
import { NOISE, NOISE_MAP } from './atmosphere'

export interface Finish {
  color: string
  rough?: number
  metal?: number
  /** 1 white lamp, 2 tail lamp, 3 soft light; 4 glazed roof tiles and 5 rough stone are patterns, not lights. */
  glow?: 0 | 1 | 2 | 3 | 4 | 5
  /** Multiplied by the instance colour. */
  paint?: boolean
}
type P3 = [number, number, number]

export class Model {
  private readonly pos: number[] = []
  private readonly nrm: number[] = []
  private readonly tone: number[] = []
  private readonly finish: number[] = []

  /** `coarse` halves the roundness of everything, for copies seen from afar. */
  constructor(private readonly coarse = false) {}

  add(source: BufferGeometry, f: Finish, at: P3 = [0, 0, 0], turn: P3 = [0, 0, 0], scale: P3 = [1, 1, 1]) {
    const g = source.index ? source.toNonIndexed() : source
    g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...scale)))
    const c = new Color(f.color), n = g.attributes.position.count
    for (const v of g.attributes.position.array) this.pos.push(v)
    for (const v of g.attributes.normal.array) this.nrm.push(v)
    for (let i = 0; i < n; i++) {
      this.tone.push(c.r, c.g, c.b)
      this.finish.push(f.rough ?? 0.6, f.metal ?? 0, f.glow ?? 0, f.paint ? 1 : 0)
    }
    return this
  }
  torus(r: number, tube: number, sides: number, around: number) { return new TorusGeometry(r, tube, this.round(sides), this.round(around)) }
  private round(n: number) { return this.coarse ? Math.max(3, Math.ceil(n * 0.45)) : n }
  box(size: P3, at: P3, f: Finish, turn?: P3) { return this.add(new BoxGeometry(...size), f, at, turn) }
  cylinder(top: number, bottom: number, height: number, at: P3, f: Finish, turn?: P3, sides = 12, open = false) { return this.add(new CylinderGeometry(top, bottom, height, this.round(sides), 1, open), f, at, turn) }
  ball(r: number, at: P3, f: Finish, scale?: P3, sides = 12) { return this.add(new SphereGeometry(r, this.round(sides), Math.max(this.coarse ? 4 : 6, this.round(sides) >> 1)), f, at, [0, 0, 0], scale) }
  tube(points: P3[], r: number, f: Finish, sides = 6, steps = points.length * 3) {
    return this.add(new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'catmullrom', 0.2), this.round(steps), r, this.round(sides)), f)
  }
  /** Skin over cross-sections that share a point count. Faces look outwards when each section runs counter-clockwise seen from the end the list runs towards. */
  loft(sections: P3[][], f: Finish, { closed = true, caps = true, smooth = true } = {}) {
    const n = sections[0].length, pos: number[] = [], idx: number[] = []
    for (const s of sections) for (const p of s) pos.push(...p)
    for (let i = 0; i + 1 < sections.length; i++) for (let k = 0; k < (closed ? n : n - 1); k++) {
      const a = i * n + k, b = i * n + ((k + 1) % n), c = a + n, d = b + n
      idx.push(a, b, c, c, b, d)
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
    g.setIndex(idx)
    const skin = smooth ? g : g.toNonIndexed()
    skin.computeVertexNormals()
    this.add(skin, f)
    if (caps && closed) for (const [s, flip] of [[sections[0], true], [sections.at(-1)!, false]] as const) {
      const tri: number[] = []
      for (let k = 1; k + 1 < n; k++) tri.push(...s[0], ...(flip ? [...s[k + 1], ...s[k]] : [...s[k], ...s[k + 1]]))
      const cap = new BufferGeometry()
      cap.setAttribute('position', new BufferAttribute(new Float32Array(tri), 3))
      cap.computeVertexNormals()
      this.add(cap, f)
    }
    return this
  }
  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3))
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nrm), 3))
    g.setAttribute('tone', new BufferAttribute(new Float32Array(this.tone), 3))
    g.setAttribute('finish', new BufferAttribute(new Float32Array(this.finish), 4))
    g.computeBoundingSphere()
    return g
  }
}

/** Rounded rectangle in the x-y plane at depth z, counter-clockwise seen from +z, with 4 x `bits` points. */
export function rounded(w: number, y0: number, y1: number, z: number, r: number, bits = 3): P3[] {
  const out: P3[] = [], hx = w / 2, k = Math.min(r, hx, (y1 - y0) / 2)
  for (const [cx, cy, a0] of [[hx - k, y1 - k, 0], [-hx + k, y1 - k, 1], [-hx + k, y0 + k, 2], [hx - k, y0 + k, 3]])
    for (let i = 0; i < bits; i++) { const a = (a0 + i / (bits - 1)) * Math.PI / 2; out.push([cx + Math.cos(a) * k, cy + Math.sin(a) * k, z]) }
  return out
}

/** `brake` drives the tail lamps of whatever uses this material. */
export function modelMaterial(brake: IUniform<number> = { value: 0 }, doubleSided = false) {
  const material = new MeshStandardMaterial(doubleSided ? { side: 2 } : {})
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uBrake: brake, tNoise: NOISE_MAP })
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 tone;\nattribute vec4 finish;\nvarying vec3 vTone;\nvarying vec4 vFinish;\nvarying vec3 vLocal;\nvarying vec3 vFace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTone = tone; vFinish = finish; vLocal = position; vFace = normal;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBrake;\nvarying vec3 vTone;\nvarying vec4 vFinish;\nvarying vec3 vLocal;\nvarying vec3 vFace;')
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${NOISE}`)
      .replace('#include <color_fragment>', /* glsl */ `
        diffuseColor.rgb = vTone;
        int lamp = int(vFinish.z + 0.5);
        if (lamp == 4) { // tiles in courses across the fall of the roof
          float flatness = max(length(vFace.xz), 0.12), px = length(fwidth(vLocal)) * 3.0;
          vec2 q = vec2(dot(vLocal, normalize(vec3(vFace.z, 0.0, -vFace.x + 1e-4))) / 0.24, vLocal.y / flatness / 0.2);
          q.x += 0.5 * mod(floor(q.y), 2.0);
          vec2 f = fract(q);
          float joint = min(smoothstep(0.0, 0.16, f.y), smoothstep(0.0, 0.13, min(f.x, 1.0 - f.x))), tile = 0.72 + 0.5 * hash12(floor(q) + 3.0);
          diffuseColor.rgb *= mix(mix(0.42, 1.0, joint) * tile, 0.86, smoothstep(0.1, 0.6, px));
        } else if (lamp == 5) {
          float n = fbm(vLocal.xz * 2.6 + vLocal.y * 1.9), m = noise(vLocal.zy * 9.0 + vLocal.x * 7.0);
          diffuseColor.rgb *= 0.45 + 0.85 * n + 0.32 * m;
        }
        #ifdef USE_COLOR
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, vFinish.w);
        #endif`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vFinish.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vFinish.y;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `
        if (lamp == 1) totalEmissiveRadiance += vec3(1.0, 0.86, 0.62) * 0.9;
        if (lamp == 2) totalEmissiveRadiance += vec3(1.0, 0.045, 0.02) * (0.45 + 3.4 * uBrake);
        if (lamp == 3) totalEmissiveRadiance += vTone * 0.35;`)
      .replace('#include <aomap_fragment>', 'float low = mix(0.42, 1.0, smoothstep(0.0, 0.9, vLocal.y));\nreflectedLight.indirectDiffuse *= low;\nreflectedLight.indirectSpecular *= low * 0.9;')
  }
  material.customProgramCacheKey = () => 'model'
  return material
}

/** Soft dark patch that sits a vehicle on the road; one metre of half length and half width at scale 1. */
export function contactShade() {
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12,
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        vAt = position.xz;
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: 'varying vec2 vAt;\nvoid main() { vec2 q = 1.0 - smoothstep(vec2(0.5, 0.66), vec2(1.0), abs(vAt)); gl_FragColor = vec4(0.012, 0.012, 0.016, 0.72 * q.x * q.y); }',
  })
  return { geometry: new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material }
}
