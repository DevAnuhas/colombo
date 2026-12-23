import { ShaderMaterial, Vector3 } from 'three'
import { NOISE } from './noise'
import { FOG_DENSITY, HORIZON, SUN } from './sky'

export const waterMaterial = new ShaderMaterial({
  uniforms: { time: { value: 0 }, sun: { value: SUN }, horizon: { value: new Vector3(...HORIZON) } },
  vertexShader: /* glsl */ `
    attribute vec4 tint;
    varying vec3 vWorld;
    varying vec3 vTint;
    varying float vDepth;
    void main() {
      vec4 world = modelMatrix * vec4(position, 1.0);
      vec4 view = viewMatrix * world;
      vWorld = world.xyz;
      vTint = pow(tint.rgb, vec3(2.2));
      vDepth = -view.z;
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader: /* glsl */ `
    uniform float time;
    uniform vec3 sun;
    uniform vec3 horizon;
    varying vec3 vWorld;
    varying vec3 vTint;
    varying float vDepth;
    ${NOISE}
    float swell(vec2 p) {
      return noise(p * 0.11 + time * vec2(0.22, 0.05)) * 1.1 + noise(p * 0.31 - time * vec2(0.12, 0.3)) * 0.45
           + noise(p * 1.3 + time * vec2(0.5, -0.4)) * 0.12;
    }
    void main() {
      vec2 p = vWorld.xz;
      float far = 1.0 / (1.0 + vDepth * 0.006); // flatten ripples before they alias
      float h = swell(p);
      vec2 slope = vec2(swell(p + vec2(0.35, 0.0)) - h, swell(p + vec2(0.0, 0.35)) - h) / 0.35;
      vec3 n = normalize(vec3(-slope.x * far, 1.4, -slope.y * far));
      vec3 v = normalize(cameraPosition - vWorld);
      float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
      vec3 r = reflect(-v, n);
      vec3 sky = mix(vec3(0.4, 0.5, 0.55), vec3(0.12, 0.28, 0.5), smoothstep(0.0, 0.5, r.y));
      vec3 color = mix(vTint * (0.8 + 0.35 * h), sky, min(fresnel, 0.5)); // waves never let it mirror fully
      color += vec3(1.0, 0.86, 0.62) * pow(max(dot(r, sun), 0.0), 260.0) * 2.2;
      gl_FragColor = vec4(color, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      // The horizon colour is already display-referred, exactly as three applies scene fog.
      float fog = 1.0 - exp(-pow(vDepth * ${FOG_DENSITY.toFixed(6)}, 2.0));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, horizon, fog);
    }`,
})
