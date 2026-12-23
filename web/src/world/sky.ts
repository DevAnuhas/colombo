import { BackSide, FogExp2, HemisphereLight, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderer } from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'
import { NOISE, NOISE_MAP, SKY, SUN } from './atmosphere'
import { QUALITY } from '../quality'
import { MIRRORED } from './water'

const DOME_VERTEX = 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'

function dome(reflection: boolean) {
  return new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, toneMapped: !reflection,
    defines: reflection ? { REFLECTION: '' } : {}, uniforms: { tNoise: NOISE_MAP },
    vertexShader: DOME_VERTEX,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${NOISE}
      ${SKY}
      void main() {
        vec3 d = normalize(vDir);
        float g = max(dot(d, SUN_DIR), 0.0);
        vec3 c = skyColor(d);
        // Fair-weather cumulus: towers near the horizon, thin streaks overhead, lit from the west.
        vec2 p = d.xz / (max(d.y, 0.0) + 0.16);
        float cover = fbm(p * 1.5 + 4.0), body = smoothstep(0.50, 0.70, cover + 0.10 * noise(p * 9.0) - 0.05);
        float lit = clamp((cover - fbm(p * 1.5 + 4.0 + normalize(SUN_DIR.xz) * 0.14)) * 4.0 + 0.55, 0.0, 1.0);
        vec3 cloud = mix(vec3(0.44, 0.42, 0.52), vec3(1.52, 1.10, 0.74), lit) + vec3(0.8, 0.5, 0.24) * pow(g, 6.0);
        c = mix(c, cloud, body * smoothstep(0.015, 0.16, d.y) * 0.82);
        vec2 q = vec2(atan(d.z, d.x) * 5.0, d.y * 15.0);
        float bank = smoothstep(0.52, 0.72, fbm(q * vec2(1.6, 1.0)) - abs(d.y - 0.09) * 2.4 + 0.12);
        c = mix(c, mix(vec3(0.58, 0.54, 0.60), vec3(1.42, 1.02, 0.70), smoothstep(0.03, 0.16, d.y)), bank * 0.6 * smoothstep(0.0, 0.04, d.y));
        #ifdef REFLECTION
          // What glass and water see below and just above the horizon: streets, and a line of buildings.
          float a = atan(d.z, d.x) * 14.0, roof = 0.03 + 0.10 * hash12(vec2(floor(a), 3.0)) * hash12(vec2(floor(a * 0.37), 7.0));
          vec3 town = mix(vec3(0.22, 0.20, 0.18), vec3(0.46, 0.39, 0.32), hash12(vec2(floor(a), 1.0))) * (0.6 + 0.6 * max(dot(d, -SUN_DIR), 0.0));
          c = mix(c, town, (1.0 - smoothstep(roof - 0.004, roof + 0.004, d.y)) * 0.75);
          c = mix(c, vec3(0.24, 0.21, 0.17), smoothstep(0.0, -0.05, d.y));
        #else
          c = mix(c, hazeColor(d) , smoothstep(0.0, -0.02, d.y));
          c += vec3(9.0, 6.6, 3.9) * smoothstep(0.99965, 0.99985, g) + vec3(1.4, 0.9, 0.45) * pow(g, 900.0);
        #endif
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

export function createSky(scene: Scene, renderer: WebGLRenderer) {
  scene.fog = new FogExp2(0xffffff, 1) // switches the haze on; colour and density live in atmosphere.ts

  const sphere = new SphereGeometry(6000, 48, 24), sky = new Mesh(sphere, dome(false))
  sky.renderOrder = -1
  sky.frustumCulled = false
  sky.layers.enable(MIRRORED)

  // Image-based light from the same sky, so glass, wet stone and paintwork reflect this afternoon.
  const surroundings = new Scene(), mirror = new Mesh(sphere, dome(true))
  surroundings.add(mirror)
  const generator = new PMREMGenerator(renderer)
  scene.environment = generator.fromScene(surroundings, 0, 1, 8000).texture
  scene.environmentIntensity = 0.62
  generator.dispose()
  mirror.material.dispose()

  const sun = new SunLight('#ffbd78', 5.6)
  sun.position.copy(SUN)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(QUALITY.shadowMap)
  sun.shadow.camera.far = QUALITY.shadowReach // metres of view depth, shared by two cascades
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.1
  sun.shadow.radius = 1.6
  // Blue from above, warm bounce from sunlit ground.
  const bounce = new HemisphereLight('#a8c0ea', '#b08a5c', 0.9)
  for (const light of [sun, bounce]) light.layers.enable(MIRRORED) // lights are filtered by layer too
  scene.add(sky, sun, bounce)

  return { follow: (camera: Vector3) => void sky.position.copy(camera), sun }
}
