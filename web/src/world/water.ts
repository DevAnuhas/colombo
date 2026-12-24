/** Ocean and lake: rippled normals, a planar mirror of the skyline, Fresnel sheen, sun glitter and surf. */
import {
  DataTexture, Frustum, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, MathUtils, Matrix4, NoColorSpace, PerspectiveCamera, Plane, RepeatWrapping, RGBAFormat,
  ShaderMaterial, Vector3, Vector4, WebGLRenderTarget, type IUniform, type Mesh, type Scene, type WebGLRenderer,
} from 'three'
import { QUALITY } from '../quality'
import { HAZE_GLSL, NOISE, NOISE_MAP, phase } from './atmosphere'

export const WATER_Y = -1
/** Objects on this layer appear in the mirror. */
export const MIRRORED = 1
const MIRROR_RANGE = 520 // metres; beyond this the analytic sky is enough

/** Tileable ripples: a few dozen sine waves whose lengths divide the tile. */
function ripples() {
  const n = 256, waves: [number, number, number, number][] = []
  let s = 7
  const roll = () => (s = (s * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 46; i++) {
    const k = 2 + Math.floor(roll() ** 1.6 * 26), a = (roll() - 0.5) * 2.5 + 0.5 // mostly one wind direction
    waves.push([Math.round(Math.cos(a) * k), Math.round(Math.sin(a) * k), roll() * 6.283, 0.9 / (k + 2)])
  }
  const data = new Uint8Array(n * n * 4)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let h = 0, dx = 0, dy = 0
    for (const [kx, ky, p, a] of waves) {
      const t = ((kx * i + ky * j) / n) * 6.28318 + p, c = Math.cos(t) * a
      h += Math.sin(t) * a
      dx += c * kx
      dy += c * ky
    }
    data.set([128 - dx * 26, 128 - dy * 26, 128 + h * 60, 255].map((v) => Math.max(0, Math.min(255, v))), (j * n + i) * 4)
  }
  const t = new DataTexture(data, n, n, RGBAFormat)
  t.colorSpace = NoColorSpace
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

export function createWater(tFields: IUniform, uFields: IUniform) {
  const target = new WebGLRenderTarget(QUALITY.mirror[0], QUALITY.mirror[1], { type: HalfFloatType, generateMipmaps: false })
  const eye = new PerspectiveCamera(), project = new Matrix4(), forward = new Vector3(), up = new Vector3(), plane = new Plane(), clip = new Vector4(), q = new Vector4()
  eye.layers.set(MIRRORED)
  const material = new ShaderMaterial({
    uniforms: {
      fogDensity: phase, time: { value: 0 }, tNoise: NOISE_MAP, tRipples: { value: ripples() }, tFields, uFields, tMirror: { value: target.texture }, uMirror: { value: 0 }, uProject: { value: project },
    },
    vertexShader: /* glsl */ `
      attribute vec4 tint;
      uniform mat4 uProject;
      varying vec3 vWorld;
      varying vec4 vMirror;
      varying float vLake;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vLake = tint.a * 255.0;
        vMirror = uProject * world;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: /* glsl */ `
      uniform float time;
      uniform sampler2D tRipples;
      uniform sampler2D tFields;
      uniform sampler2D tMirror;
      uniform vec3 uFields;
      uniform float uMirror;
      varying vec3 vWorld;
      varying vec4 vMirror;
      varying float vLake;
      ${NOISE}
      ${HAZE_GLSL}
      vec3 wave(vec2 p) { return texture2D(tRipples, p).xyz * 2.0 - 1.0; }
      vec3 wave(vec2 p, float blur) { return texture2D(tRipples, p, blur).xyz * 2.0 - 1.0; }
      void main() {
        vec2 p = vWorld.xz;
        vec3 toEye = cameraPosition - vWorld;
        float dist = length(toEye), lake = step(0.5, vLake);
        vec3 v = toEye / dist;
        vec2 uv = (p - uFields.xy) * uFields.z;
        float shore = uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ? 17.5 : texture2D(tFields, uv).b * 25.5 - 8.0;

        // Swell, chop and ripples travel at different speeds and headings, so the pattern never repeats.
        // Each octave is turned by its own odd angle; aligned tiles would show as a grid from the air.
        // Ripples finer than a few pixels only turn the reflection into grain, so they blur away with distance.
        float blur = clamp(log2(dist / 14.0), 0.0, 3.0);
        vec3 a = wave(mat2(0.921, 0.390, -0.390, 0.921) * p / 46.0 + time * vec2(0.021, 0.006)), b = wave(mat2(-0.292, 0.956, -0.956, -0.292) * p / 17.0 + time * vec2(0.03, -0.022), blur * 0.6), c = wave(mat2(0.545, -0.839, 0.839, 0.545) * p / 5.3 - time * vec2(0.055, 0.06), blur);
        a.z *= 1.0 / (1.0 + dist * 0.008); // only the nearest swell is worth shading
        float gusts = smoothstep(0.3, 0.72, fbm(p * 0.011 + time * 0.012));
        vec2 slope = mix(a.xy * 0.15 + b.xy * 0.12 + c.xy * 0.085, b.xy * 0.035 + c.xy * mix(0.030, 0.085, gusts), lake);
        slope *= mix(1.0, 0.55 + 0.75 * gusts, 1.0 - lake) / (1.0 + dist * mix(0.0034, 0.004, lake));
        vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
        float nv = max(dot(n, v), 0.0), fresnel = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
        fresnel = mix(min(fresnel, 0.62), min(fresnel * 1.12 + 0.03, 0.86), lake); // waves turn part of the surface back to the eye

        vec3 r = reflect(-v, n);
        r.y = abs(r.y);
        vec3 sky = skyColor(normalize(r));
        vec2 m = vMirror.xy / vMirror.w + slope * vec2(0.55, 1.1) * mix(0.35, 1.0, clamp(20.0 / dist, 0.0, 1.0));
        vec2 inside = smoothstep(vec2(0.0), vec2(0.03), m) * (1.0 - smoothstep(vec2(0.97), vec2(1.0), m));
        // Long vertical smears, as real ripples give.
        float smear = 0.010 + 0.05 * length(slope);
        vec3 image = texture2D(tMirror, m).rgb * 0.28;
        for (int i = 1; i <= 3; i++) {
          vec2 step_ = vec2(0.0, smear * float(i) * 0.7);
          image += (texture2D(tMirror, m + step_).rgb + texture2D(tMirror, m - step_).rgb) * (0.18 - 0.03 * float(i));
        }
        sky = mix(sky, image, uMirror * inside.x * inside.y * mix(0.7, 1.0, lake));

        // Body colour: silt-green lake, teal sea that goes sandy where it shoals.
        float shoal = exp(-max(shore, 0.0) * 0.16);
        vec3 body = mix(mix(vec3(0.012, 0.085, 0.105), vec3(0.17, 0.20, 0.135), shoal), mix(vec3(0.036, 0.058, 0.030), vec3(0.068, 0.082, 0.040), shoal + 0.4 * gusts), lake);
        body *= 0.9 + 0.5 * a.z * (1.0 - lake);
        body += vec3(0.02, 0.07, 0.06) * pow(max(dot(v, -SUN_DIR) * 0.5 + 0.5, 0.0), 3.0) * max(a.z + 0.3, 0.0) * (1.0 - lake);
        vec3 color = mix(body * (1.0 - 0.88 * night), sky, fresnel);

        vec3 h = normalize(SUN_DIR + v);
        vec2 sparkle = c.xy + wave(p / 1.9 + time * vec2(0.09, -0.07)).xy * clamp(60.0 / dist, 0.0, 1.0);
        vec3 fine = normalize(vec3(slope.x + sparkle.x * 0.13, 1.0, slope.y + sparkle.y * 0.13));
        color += (1.0 - 0.95 * night) * vec3(5.2, 3.5, 1.9) * pow(max(dot(fine, h), 0.0), mix(230.0, 420.0, lake)) * mix(1.0, 0.7, lake);

        // Surf: lines of foam roll in, break and leave lace behind them.
        float lace = noise(p * 0.9 + a.xy * 2.0) * 0.45 + noise(p * 2.6 - time * 0.2) * 0.33 + noise(p * 7.0 + time * 0.3) * 0.22;
        float set = sin(shore * 0.62 + time * 0.75 + 3.0 * noise(p * 0.035)) * 0.5 + 0.5;
        float surf = smoothstep(0.80, 0.98, set) * smoothstep(15.0, 3.0, shore) + smoothstep(2.6, 0.1, shore + 1.2 * sin(time * 0.6 + p.y * 0.05));
        // Whitecaps are rare and drawn out along the crest; anything more reads as static.
        float crest = noise(mat2(0.921, 0.390, -0.390, 0.921) * p * vec2(0.55, 0.12) + time * vec2(0.25, 0.0));
        float caps = smoothstep(0.80, 0.95, crest) * smoothstep(0.0, 0.35, b.z) * 0.55 * (1.0 - smoothstep(160.0, 420.0, dist)) * smoothstep(0.45, 0.8, gusts);
        float foam = mix(max(clamp(surf, 0.0, 1.0) * smoothstep(0.50, 0.86, lace + surf * 0.26), caps), 0.22 * smoothstep(0.55, 0.05, shore) * lace, lake);
        color = mix(color, vec3(0.92, 0.84, 0.74) * (1.0 - 0.86 * night), foam * 0.85);

        color = mix(color, hazeColor(-toEye), hazeAmount(dist, 0.0));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })

  const frustum = new Frustum(), view = new Matrix4()
  return {
    material,
    /** Draw the skyline upside down for the frame about to be rendered, if any nearby water is in view. */
    reflect(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, surfaces: Mesh[]) {
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      const near = surfaces.some((m) => {
        const s = m.geometry.boundingSphere!, k = m.matrixWorld.elements
        return Math.hypot(s.center.x * k[0] + k[12] - camera.position.x, s.center.z * k[0] + k[14] - camera.position.z) - s.radius * k[0] < MIRROR_RANGE && frustum.intersectsObject(m)
      })
      material.uniforms.uMirror.value = near ? MathUtils.clamp(2.5 - camera.position.y / 200, 0, 1) : 0 // from high up it covers too little of the water
      if (!near) return
      camera.getWorldDirection(forward)
      eye.position.set(camera.position.x, 2 * WATER_Y - camera.position.y, camera.position.z)
      eye.up.copy(up.set(0, 1, 0))
      eye.lookAt(eye.position.x + forward.x, eye.position.y - forward.y, eye.position.z + forward.z)
      eye.near = camera.near
      eye.far = camera.far
      eye.updateMatrixWorld()
      eye.projectionMatrix.copy(camera.projectionMatrix)
      // The mirrored view keeps left and right, so x needs no flip; clip space maps to 0..1.
      project.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(eye.matrixWorldInverse)
      // Tilt the near plane onto the water (Lengyel), so quay walls below the surface stay out of the picture.
      plane.setComponents(0, 1, 0, -WATER_Y).applyMatrix4(eye.matrixWorldInverse)
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
      const e = eye.projectionMatrix.elements
      q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14])
      clip.multiplyScalar(2 / clip.dot(q))
      e[2] = clip.x
      e[6] = clip.y
      e[10] = clip.z + 1
      e[14] = clip.w
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert()

      const shadows = renderer.shadowMap.autoUpdate
      renderer.shadowMap.autoUpdate = false
      renderer.setRenderTarget(target)
      renderer.clear()
      renderer.render(scene, eye)
      renderer.setRenderTarget(null)
      renderer.shadowMap.autoUpdate = shadows
    },
  }
}
