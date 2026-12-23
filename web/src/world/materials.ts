/**
 * Surface shaders. Tiles carry only position, normal, colour and a class number, so facades, asphalt and
 * grass are all generated here in world metres. Detail fades out by pixel size to stay free of shimmer.
 */
import { MeshLambertMaterial, type Material } from 'three'
import type { MeshKind } from '../tiles/format'
import { NOISE } from './noise'
import { waterMaterial } from './water'

const VERTEX_PARS = /* glsl */ `
attribute vec4 posTop;
attribute vec4 nrmSeed;
attribute vec4 tint;
varying vec3 vWorld;
varying vec3 vTint;
varying float vClass;
varying float vUp;
#ifdef FACADE
attribute vec2 along;
varying vec4 vWall; // metres along, wall length, building top, seed
#endif
`

const VERTEX_MAIN = /* glsl */ `
vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
vTint = pow(tint.rgb, vec3(2.2));
vClass = tint.a * 255.0;
vUp = normal.y;
#ifdef FACADE
float unit = modelMatrix[0][0];
vWall = vec4(along * unit, posTop.w * unit, nrmSeed.w * 127.0);
#endif
`

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vTint;
varying float vClass;
varying float vUp;
#ifdef FACADE
varying vec4 vWall;
#endif
${NOISE}
// 1 inside [lo, hi], antialiased over w.
float band(float v, float lo, float hi, float w) { return smoothstep(lo - w, lo + w, v) * (1.0 - smoothstep(hi - w, hi + w, v)); }
`

const FACADE = /* glsl */ `
vec3 surface = vTint;
float seed = vWall.w;
int style = int(vClass + 0.5);
if (style > 0) {
  const float FLOOR = 3.2;
  float u = vWall.x, len = vWall.y, y = vWorld.y, top = vWall.z;
  vec2 px = max(fwidth(vec2(u, y)), vec2(1e-4)); // metres per pixel
  float level = floor(y / FLOOR), fy = fract(y / FLOOR);
  float pitch = style == 2 ? 1.6 : style == 3 ? 3.4 : style == 4 ? 3.0 : 2.7 + 0.6 * fract(seed * 0.37);
  float bays = max(1.0, floor(len / pitch + 0.5)), bx = u / len * bays, fx = fract(bx);
  float wx = px.x * bays / len, wy = px.y / FLOOR;
  float detail = 1.0 - smoothstep(0.25, 0.8, max(wx, wy));
  bool glazed = len > 1.8 && (level + 1.0) * FLOOR < top - 0.3 && y > 0.0;
  surface *= 0.9 + 0.16 * fbm(vec2(u * 0.35 + seed, y * 0.12)); // rain staining

  float glass = 0.0, average = 0.0;
  if (style == 2) { average = 0.82; glass = band(fx, 0.05, 0.95, wx) * band(fy, 0.2, 0.985, wy); }
  else if (style == 3) { average = 0.42; glass = band(fy, 0.34, 0.8, wy) * band(fx, 0.03, 0.97, wx); }
  else if (style != 5) { average = 0.24; glass = band(fx, 0.27, 0.73, wx) * band(fy, 0.3, 0.78, wy); }
  if (style == 4 && level < 0.5) { // shopfront: signboard over shutters and open doors
    float shop = hash12(vec2(floor(bx * 0.5), seed + floor(vWorld.x * 0.02)));
    vec3 sign = 0.5 + 0.3 * cos(6.283 * (shop + vec3(0.0, 0.33, 0.62)));
    surface = mix(surface, sign * sign, band(fy, 0.76, 0.97, wy) * 0.85);
    average = 0.5; glass = band(fx, 0.06, 0.94, wx) * band(fy, 0.0, 0.7, wy);
  }
  if (style == 5) surface *= 1.0 - 0.14 * step(0.5, fract(u * 1.6)) * (1.0 - smoothstep(0.1, 0.35, px.x));
  if (!glazed) { glass = 0.0; average = 0.0; }
  glass = mix(average, glass, detail);

  float room = hash12(vec2(floor(bx) + seed * 3.0, level));
  vec3 view = normalize(vWorld - cameraPosition);
  float fresnel = 0.12 + 0.6 * pow(1.0 - abs(dot(view, normalize(vNormalWorld))), 3.0);
  vec3 pane = mix(vec3(0.025, 0.035, 0.042), vec3(0.09, 0.085, 0.07), mix(0.3, room, detail));
  if (style == 2) pane = mix(pane, vTint * 0.55, 0.6);
  surface = mix(surface, pane, glass);
  totalEmissiveRadiance += vec3(0.42, 0.56, 0.68) * fresnel * glass * (style == 2 ? 0.55 : 0.3);
  surface *= mix(0.62, 1.0, smoothstep(-0.5, 5.0, y)); // contact shade at street level
} else {
  surface *= 0.86 + 0.24 * fbm(vWorld.xz * 0.35 + seed);
}
diffuseColor.rgb = surface;
`

const GROUND = /* glsl */ `
vec3 surface = vTint;
int kind = int(vClass + 0.5);
vec2 p = vWorld.xz;
vec2 w = fwidth(p);
float px = max(w.x, w.y);
float fine = 1.0 - smoothstep(0.02, 0.25, px), coarse = 1.0 - smoothstep(0.3, 3.0, px);
float broad = fbm(p * 0.045), patchy = fbm(p * 0.4);
if (vUp < 0.5) { // quay wall
  surface *= 0.75 + 0.3 * patchy;
  surface *= mix(0.45, 1.0, smoothstep(-1.1, -0.5, vWorld.y));
} else if (kind == 10) surface *= 0.86 + 0.22 * broad + 0.14 * (patchy - 0.5) * coarse + 0.16 * (noise(p * 14.0) - 0.5) * fine;
else if (kind == 12 || kind == 13) {
  vec2 g = abs(fract(p / 0.6) - 0.5) * 0.6;
  surface *= 0.92 + 0.16 * (broad - 0.5) + 0.12 * (hash12(floor(p / 0.6)) - 0.5) * fine;
  surface *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.02 + px, 0.3 - max(g.x, g.y))) * fine;
} else if (kind == 15) { // tropical lawn: worn to dry straw in patches
  surface = mix(surface, vec3(0.42, 0.34, 0.17), smoothstep(0.48, 0.72, broad) * 0.6);
  surface *= 0.82 + 0.36 * patchy + 0.3 * (noise(p * 9.0) - 0.5) * fine;
} else surface *= 0.84 + 0.2 * broad + 0.18 * patchy * coarse + 0.16 * (noise(p * 7.0) - 0.5) * fine;
diffuseColor.rgb = surface;
`

function surfaceMaterial(body: string, facade: boolean, parameters: ConstructorParameters<typeof MeshLambertMaterial>[0] = {}) {
  const material = new MeshLambertMaterial(parameters)
  if (facade) material.defines = { ...material.defines, FACADE: '' }
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}\nvarying vec3 vNormalWorld;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}\nvNormalWorld = normal;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}\nvarying vec3 vNormalWorld;`)
      .replace('#include <color_fragment>', body)
  }
  material.customProgramCacheKey = () => (facade ? 'facade' : 'ground')
  return material
}

export function createMaterials(): Record<MeshKind, Material> {
  return {
    buildings: surfaceMaterial(FACADE, true),
    ground: surfaceMaterial(GROUND, false),
    water: waterMaterial,
    // Paint sits 2 cm above the asphalt; the offset keeps it stable when that is less than a depth step.
    marks: new MeshLambertMaterial({ color: '#d9d6c9', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }),
  }
}
