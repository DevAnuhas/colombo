/**
 * One late afternoon over the Indian Ocean, shared by every shader: where the sun is, what the sky looks like in
 * a given direction, and how haze takes over with distance. Colours are linear and scene-referred.
 */
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, ShaderChunk, Vector3 } from 'three'

/** Sun direction: about 20 degrees up in the west-south-west, shortly before five on a December afternoon. */
export const SUN = new Vector3(-0.858, 0.335, 0.282).normalize()

/** Noise baked once instead of hashed dozens of times per pixel: red is smooth value noise, green four octaves of it. */
function bakeNoise() {
  const n = 512, data = new Uint16Array(n * n * 2)
  const octave = (cells: number, salt: number) => {
    const lattice = Float32Array.from({ length: cells * cells }, (_, i) => { const v = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453; return v - Math.floor(v) })
    return (x: number, y: number) => {
      const u = (x / n) * cells, v = (y / n) * cells, i = Math.floor(u), j = Math.floor(v), i1 = (i + 1) % cells, j1 = (j + 1) % cells
      let f = u - i, g = v - j
      f *= f * (3 - 2 * f)
      g *= g * (3 - 2 * g)
      const a = lattice[j * cells + i], b = lattice[j * cells + i1], c = lattice[j1 * cells + i], d = lattice[j1 * cells + i1]
      return a + (b - a) * f + (c - a) * g + (a - b - c + d) * f * g
    }
  }
  const single = octave(128, 1), octaves = [octave(32, 2), octave(64, 3), octave(128, 4), octave(256, 5)], weights = [0.5, 0.27, 0.15, 0.08]
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    data[(y * n + x) * 2] = DataUtils.toHalfFloat(single(x, y))
    data[(y * n + x) * 2 + 1] = DataUtils.toHalfFloat(octaves.reduce((s, o, k) => s + o(x, y) * weights[k], 0))
  }
  const t = new DataTexture(data, n, n, RGFormat, HalfFloatType)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
/** Every material that includes NOISE needs this uniform as `tNoise`. */
export const NOISE_MAP = { value: bakeNoise() }

/** Value noise with features one unit across, used by sky, water and surfaces. */
export const NOISE = /* glsl */ `
uniform sampler2D tNoise;
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { return texture2D(tNoise, p / 128.0).r; }
float fbm(vec2 p) { return texture2D(tNoise, p / 32.0).g; }
`

const vec = (v: Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(', ')})`

export const SKY = /* glsl */ `
const vec3 SUN_DIR = ${vec(SUN)};
/** Haze colour towards a horizontal direction: peach under the sun, pale blue opposite. */
vec3 hazeColor(vec3 d) {
  float s = dot(normalize(d.xz + 1e-5), normalize(SUN_DIR.xz)) * 0.5 + 0.5;
  return mix(vec3(0.50, 0.53, 0.60), vec3(1.22, 0.80, 0.46), s * (0.22 + 0.78 * s * s));
}
/** Clear sky without clouds or the sun's disc. */
vec3 skyColor(vec3 d) {
  float up = max(d.y, 0.0), g = max(dot(d, SUN_DIR), 0.0);
  vec3 c = mix(vec3(0.30, 0.45, 0.70), vec3(0.075, 0.18, 0.44), smoothstep(0.05, 0.85, up));
  c = mix(hazeColor(d), c, 1.0 - exp(-up * 5.0));
  return c + vec3(1.0, 0.64, 0.32) * (0.22 * pow(g, 5.0) + 0.5 * pow(g, 40.0));
}
`

/** Haze thickens with distance and thins with height, so tower tops stay clearer than the streets below them. */
const HAZE = /* glsl */ `
float hazeAmount(float dist, float height) {
  float thin = mix(1.0, 0.62, smoothstep(0.0, 320.0, height));
  return 1.0 - exp(-pow(dist * 0.00046 * thin, 1.45));
}
`

/**
 * Make three's fog follow the sky. The mix moves in front of tone mapping, so distant buildings and the sky
 * behind them go through the same curve and meet without a seam.
 */
export function installHaze() {
  ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogRay;\n#endif'
  ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogRay = mvPosition.xyz * mat3(viewMatrix);\n#endif'
  ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vFogRay;\n${SKY}${HAZE}\n#endif`
  ShaderChunk.fog_fragment = ''
  ShaderChunk.opaque_fragment += /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(vFogRay), hazeAmount(length(vFogRay), cameraPosition.y + vFogRay.y));
#endif
`
}
export const HAZE_GLSL = SKY + HAZE
