/**
 * Materials for the tiles: three's physically based material with its inputs computed in the shader. Tiles carry only
 * shape, paint and a class number; texture comes from the surface library, placed in world metres.
 */
import { Color, DataTexture, FloatType, LinearFilter, MeshStandardMaterial, NoColorSpace, RGBAFormat, ShaderChunk, Vector3, type IUniform, type Material } from 'three'
import { lookTable } from '../kit/looks'
import { riseAt } from '../kit/MeshBuilder'
import { OVERHEAD } from '../ride/Collision'
import type { Decks } from '../street/flyovers'
import type { Manifest, MeshKind } from '../tiles/format'
import { NOISE, NOISE_MAP } from './atmosphere'
import { FACADE } from './facade.glsl'
import { GROUND } from './ground.glsl'
import { LAYER_DEFINES, type Library } from './textures'
import { createWater } from './water'

const FIELD_STEP = 2 // metres between distance-field samples

/** The distance fields of every loaded tile in one map: for the shaders, and for wheels finding the kerb. */
export class Fields {
  readonly size: number
  readonly data: Uint8Array<ArrayBuffer>
  readonly texture: DataTexture
  private readonly lifted: Uint8Array
  private readonly x0: number
  private readonly z0: number
  /** The flyovers above this ground. */
  decks?: Decks

  constructor(private readonly manifest: Manifest) {
    this.size = (manifest.samples - 1) * manifest.grid.n + 1
    this.data = new Uint8Array(this.size * this.size * 4)
    for (let i = 0; i < this.data.length; i += 4) this.data[i] = this.data[i + 2] = 255 // no wall and no shore nearby
    this.lifted = new Uint8Array(this.size * this.size)
    this.x0 = manifest.grid.x0
    this.z0 = manifest.grid.z0
    this.texture = new DataTexture(this.data, this.size, this.size, RGBAFormat)
    this.texture.colorSpace = NoColorSpace
    this.texture.magFilter = this.texture.minFilter = LinearFilter
    this.texture.needsUpdate = true
  }

  /** Offset and scale from world metres to texture coordinates. */
  get placement() { return new Vector3(this.x0 - FIELD_STEP / 2, this.z0 - FIELD_STEP / 2, 1 / (this.size * FIELD_STEP)) }

  /** Copy a tile in; returns a texture holding just that patch, for a partial upload. */
  write(tx: number, tz: number, fields: Uint8Array<ArrayBuffer>, rise?: Uint8Array<ArrayBuffer>) {
    const n = this.manifest.samples, x = tx * (n - 1), y = tz * (n - 1)
    for (let row = 0; row < n; row++) this.data.set(fields.subarray(row * n * 4, (row + 1) * n * 4), ((y + row) * this.size + x) * 4)
    if (rise) for (let row = 0; row < n; row++) this.lifted.set(rise.subarray(row * n, (row + 1) * n), (y + row) * this.size + x)
    const patch = new DataTexture(fields, n, n, RGBAFormat)
    patch.needsUpdate = true
    return { patch, x, y }
  }

  /** How far a bridge, or the bank leading up to it, lifts the street here. On a flyover for what was as high as `near`. */
  rise(x: number, z: number, near = 0) {
    const u = (x - this.x0) / FIELD_STEP, v = (z - this.z0) / FIELD_STEP
    const ground = u < 0 || v < 0 || u > this.size - 1 || v > this.size - 1 ? 0 : riseAt(this.lifted, this.size, u, v)
    return Math.max(ground, this.decks?.under(x, z, near) ?? 0)
  }

  /** Reject candidate sidewalk spawns inside footprints or the ramp of a flyover, across a shore or in the carriageway. */
  sidewalk(x: number, z: number) {
    const i = Math.round((x - this.x0) / FIELD_STEP), j = Math.round((z - this.z0) / FIELD_STEP)
    if (i < 0 || j < 0 || i >= this.size || j >= this.size) return false
    const k = (j * this.size + i) * 4
    return this.data[k] > 10 && (this.data[k + 2] < 80 || this.rise(x, z) > 0.2) && this.height(x, z) > 0.08 && (this.decks?.at(x, z) ?? OVERHEAD) >= OVERHEAD
  }

  /** Height above the street: the pavement stands 12 cm above the carriageway, with the kerb rounded off for the wheels. */
  height(x: number, z: number, near = 0) {
    if (this.decks?.under(x, z, near) !== undefined) return 0
    const u = (x - this.x0) / FIELD_STEP, v = (z - this.z0) / FIELD_STEP, i = Math.floor(u), j = Math.floor(v)
    if (i < 0 || j < 0 || i >= this.size - 1 || j >= this.size - 1) return 0
    const at = (a: number, b: number) => this.data[(b * this.size + a) * 4 + 1], f = u - i, g = v - j
    const road = ((at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g) / 20 - 4
    return 0.12 * Math.min(1, Math.max(0, 0.5 - road * 2))
  }
}

const VERTEX_PARS = /* glsl */ `
attribute vec4 tint;
varying vec3 vWorld;
varying float vClass;
#ifdef FACADE
attribute vec4 posTop;
attribute vec4 nrmSeed;
attribute vec4 along;
varying vec3 vNormalW;
varying vec3 vTint;
varying vec4 vWall;  // metres along, metres up or wall length, building top, seed
varying vec2 vTrait; // facades: ground and upper storey height in mm; signs: number
#endif
`
const VERTEX_MAIN = /* glsl */ `
vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vClass = tint.a * 255.0;
#ifdef FACADE
vNormalW = normal;
vTint = pow(tint.rgb, vec3(2.2));
vWall = vec4(along.xy * 0.02, posTop.w * modelMatrix[0][0], nrmSeed.w * 127.0);
vTrait = along.zw;
#endif
`
const FRAGMENT_PARS = /* glsl */ `
precision highp sampler2DArray;
varying vec3 vWorld;
varying float vClass;
#ifdef FACADE
varying vec3 vNormalW;
varying vec3 vTint;
varying vec4 vWall;
varying vec2 vTrait;
#endif
uniform sampler2DArray tAlbedo;
uniform sampler2DArray tNormal;
uniform sampler2D tFields;
uniform sampler2D tSigns;
uniform vec3 uFields;
${LAYER_DEFINES}
${NOISE}
vec3 gAlbedo = vec3(0.5), gNormal = vec3(0.0, 1.0, 0.0), gGlow = vec3(0.0);
float gRough = 0.9, gMetal = 0.0, gAO = 1.0, gSun = 1.0, gSpec = 0.6;
struct Tex { vec3 c; float h; vec3 n; float r; float ao; };
Tex tex(float layer, vec2 uv) {
  vec4 a = texture(tAlbedo, vec3(uv, layer)), b = texture(tNormal, vec3(uv, layer));
  return Tex(a.rgb, a.a, vec3(b.xy * 2.0 - 1.0, 0.0), b.z, b.w);
}
vec4 fieldsAt(vec2 p) {
  vec2 uv = (p - uFields.xy) * uFields.z;
  return uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ? vec4(1.0, 0.0, 0.0, 0.0) : texture2D(tFields, uv);
}
/** Metres outside the tile grid; zero or less inside it. */
float outside(vec2 p) { vec2 half_ = vec2(0.5 / uFields.z), d = abs(p - uFields.xy - half_) - half_; return max(d.x, d.y); }
// 1 inside [lo, hi], antialiased over w.
float band(float v, float lo, float hi, float w) { return smoothstep(lo - w, lo + w, v) * (1.0 - smoothstep(hi - w, hi + w, v)); }
`

/** Direct sunlight times gSun, the shade that shaders work out for themselves. */
const LIGHTS = ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= [^;]*getSunShadow[^;]*;/, '$&\n\t\tdirectLight.color *= gSun;')

function surfaceMaterial(body: string, facade: boolean, uniforms: Record<string, IUniform>) {
  const material = new MeshStandardMaterial()
  if (facade) material.defines = { ...material.defines, FACADE: '' }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', facade ? '#include <beginnormal_vertex>' : 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAGMENT_PARS}\n${body}`)
      .replace('#include <color_fragment>', 'surface();\ndiffuseColor.rgb = max(gAlbedo, vec3(0.0));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= gAO;\nreflectedLight.indirectSpecular *= gAO * gSpec;')
  }
  material.customProgramCacheKey = () => (facade ? 'facade' : 'ground')
  return material
}

/** The facades in kit/looks.ts as a texture: one row each. */
function lookTexture() {
  const rows = lookTable(), data = new Float32Array(rows.length * 20), color = new Color()
  rows.forEach((l, i) => data.set([
    ...color.set(l.glass).toArray(), l.bay, ...color.set(l.frame).toArray(), 0, l.side, l.sill, l.head, l.depth, l.across, l.up, l.bar, l.mirror, l.vary, l.lit, l.lamps, l.pattern,
  ], i * 20))
  const texture = new DataTexture(data, 5, rows.length, RGBAFormat, FloatType)
  texture.needsUpdate = true
  return texture
}

export function createMaterials(library: Library, fields: Fields) {
  if (LIGHTS === ShaderChunk.lights_fragment_begin) throw new Error('three changed its light loop: gSun is not applied')
  const uniforms = {
    tAlbedo: { value: library.albedo }, tNormal: { value: library.normal }, tSigns: { value: library.signs },
    tFields: { value: fields.texture }, uFields: { value: fields.placement }, tNoise: NOISE_MAP, tLooks: { value: lookTexture() },
  }
  const kit = surfaceMaterial(FACADE, true, uniforms), ground = surfaceMaterial(GROUND, false, uniforms), marks = surfaceMaterial(GROUND, false, uniforms)
  // Paint sits 2 cm above the asphalt; the offset keeps it stable when that is less than a depth step.
  Object.assign(marks, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })
  const water = createWater(uniforms.tFields, uniforms.uFields)
  return { tiles: { buildings: kit, relief: kit, ground, marks, water: water.material } satisfies Record<MeshKind, Material>, water }
}
