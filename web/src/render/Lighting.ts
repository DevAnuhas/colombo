import {
  BackSide,
  Color,
  FogExp2,
  HemisphereLight,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
} from 'three'
import { SunLight } from 'three/addons/lights/SunLight.js'
import { NOISE, NOISE_MAP, SKY, SUN, phase } from '../world/atmosphere'
import { QUALITY } from '../quality'
import { MIRRORED } from '../world/water'

const DOME_VERTEX = 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'

function dome(reflection: boolean) {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: !reflection,
    defines: reflection ? { REFLECTION: '' } : {},
    uniforms: { tNoise: NOISE_MAP, fogDensity: phase },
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
        vec3 nocturne = skyColor(d) + vec3(0.025, 0.032, 0.051) * body * lit;
        float star = step(0.9985, hash12(floor(q * 43.0))) * (1.0 - body) * smoothstep(0.13, 0.5, d.y);
        c = mix(c, nocturne + vec3(star * 0.38), night);
        #ifdef REFLECTION
          // What glass and water see below and just above the horizon: streets, and a line of buildings.
          float a = atan(d.z, d.x) * 14.0, roof = 0.03 + 0.10 * hash12(vec2(floor(a), 3.0)) * hash12(vec2(floor(a * 0.37), 7.0));
          vec3 town = mix(vec3(0.22, 0.20, 0.18), vec3(0.46, 0.39, 0.32), hash12(vec2(floor(a), 1.0))) * (0.6 + 0.6 * max(dot(d, -SUN_DIR), 0.0));
          c = mix(c, town * (1.0 - night * 0.91), (1.0 - smoothstep(roof - 0.004, roof + 0.004, d.y)) * 0.75);
          c = mix(c, vec3(0.24, 0.21, 0.17) * (1.0 - night * 0.95), smoothstep(0.0, -0.05, d.y));
        #else
          c = mix(c, hazeColor(d) , smoothstep(0.0, -0.02, d.y));
        #endif
        c += mix(vec3(16.0, 10.0, 5.0), vec3(1.9, 2.4, 3.3), night) * smoothstep(0.99976, 0.99991, g) + mix(vec3(1.4, 0.9, 0.45), vec3(0.07, 0.12, 0.2), night) * pow(g, 900.0);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

export const times = ['Morning', 'Golden Hour', 'Night'] as const
export type Quality = 'High' | 'Medium' | 'Low'
export const mobile = QUALITY.handheld

const east = new Vector3(0.76, 0.68, 0.26),
  moon = new Vector3(-0.32, 0.66, -0.68)
const daylight = new Color('#fff1d8'),
  sunset = new Color('#ffb064'),
  lunar = new Color('#9abaff')

export class Lighting {
  private index = 0
  private elapsed = 0
  private readonly sun = new SunLight()
  private readonly bounce = new HemisphereLight('#bdd8ff', '#c89b71')
  private readonly sky = new Mesh(new SphereGeometry(6000, 48, 24), dome(false))
  private readonly fog = new FogExp2(0xffffff)
  private readonly environments
  night = 0

  constructor(
    private scene: Scene,
    renderer: WebGLRenderer,
  ) {
    scene.fog = this.fog
    this.sky.renderOrder = -1
    this.sky.frustumCulled = false
    for (const obj of [this.sky, this.sun, this.bounce]) {
      obj.layers.enable(MIRRORED)
      scene.add(obj)
    }
    // Bake once per sky. Reuse across cycles instead of filtering six faces per frame.
    const surroundings = new Scene(),
      mirror = new Mesh(this.sky.geometry, dome(true))
    surroundings.add(mirror)
    const generator = new PMREMGenerator(renderer)
    this.environments = times.map((_, i) => {
      phase.value = i
      return generator.fromScene(surroundings, 0, 1, 8000, { size: mobile ? 64 : 128 }).texture
    })
    generator.dispose()
    phase.value = 0
    mirror.material.dispose()
    this.sun.castShadow = true
    this.update(0, this.sky.position)
  }

  // Three's SunLightShadow fits and texel-snaps two overlapping CSM frusta.
  // Shorter reach reduces the near split from ~160 m to ~80 m on High.
  quality(quality: Quality) {
    const shadow = this.sun.shadow
    shadow.map?.dispose()
    shadow.map = null
    shadow.mapSize.setScalar(quality === 'High' ? 2048 : quality === 'Medium' ? 1024 : 512)
    shadow.camera.far = quality === 'High' ? 310 : quality === 'Medium' ? 230 : 155
    shadow.normalBias = quality === 'High' ? 0.035 : 0.065
    shadow.bias = -0.00014
    shadow.radius = 1.25
  }

  /** Shadows for views from the air: farther than anybody on the street can see, on larger maps to match. */
  reach(metres: number, size: number) {
    const shadow = this.sun.shadow
    if (shadow.mapSize.x !== size) {
      shadow.map?.dispose()
      shadow.map = null
      shadow.mapSize.setScalar(size)
    }
    shadow.camera.far = metres
    shadow.normalBias = Math.max(0.035, metres / size / 4)
  }

  get name() {
    return times[this.index]
  }
  next() {
    this.pick(times[(this.index + 1) % 3])
  }
  pick(name: (typeof times)[number]) {
    this.index = times.indexOf(name)
    this.elapsed = 0
  }
  update(dt: number, eye: Vector3) {
    // Four minutes per preset, fading into the next over the last 24 seconds.
    this.elapsed += dt
    if (this.elapsed >= 240) this.next()
    const aim = this.index + Math.max(0, (this.elapsed - 216) / 24)
    const delta = ((aim - phase.value + 4.5) % 3) - 1.5
    phase.value = this.fog.density = (phase.value + delta * (1 - Math.exp(-4 * dt)) + 3) % 3
    const t = phase.value,
      am = Math.max(0, 1 - Math.min(t, 3 - t))
    const night = (this.night = Math.max(0, 1 - Math.abs(t - 2)))
    this.sky.position.copy(eye)
    this.sun.position.copy(SUN).lerp(east, am).lerp(moon, night).normalize()
    this.sun.color.copy(sunset).lerp(daylight, am).lerp(lunar, night)
    this.sun.intensity = 5.9 - 0.9 * am - 5.31 * night
    this.bounce.intensity = 0.88 + 0.25 * am - 0.62 * night
    this.scene.environment = this.environments[Math.round(t) % 3]
    this.scene.environmentIntensity = 0.68 + 0.16 * night
  }
}
