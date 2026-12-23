import { BackSide, Color, DirectionalLight, FogExp2, HemisphereLight, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Scene } from 'three'
import { NOISE } from './noise'

/** Mid-afternoon sun over the Indian Ocean: west-south-west and fairly high. */
export const SUN = new Vector3(-0.62, 0.66, 0.42).normalize()
export const HORIZON: [number, number, number] = [0.773, 0.831, 0.847] // display-referred haze
export const FOG_DENSITY = 0.00042

const SHADOW_REACH = 150
const SHADOW_SIZE = 2048

export function createSky(scene: Scene) {
  scene.fog = new FogExp2(new Color().setRGB(...HORIZON, 'srgb'), FOG_DENSITY)

  const dome = new Mesh(
    new SphereGeometry(5000, 32, 16),
    new ShaderMaterial({
      side: BackSide, depthWrite: false, fog: false, toneMapped: false,
      uniforms: { sun: { value: SUN }, horizon: { value: new Vector3(...HORIZON) } },
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform vec3 sun;
        uniform vec3 horizon;
        varying vec3 vDir;
        ${NOISE}
        void main() {
          vec3 d = normalize(vDir);
          float up = max(d.y, 0.0), glow = max(dot(d, sun), 0.0);
          vec3 c = mix(horizon, vec3(0.45, 0.66, 0.84), smoothstep(0.0, 0.28, up));
          c = mix(c, vec3(0.2, 0.44, 0.72), smoothstep(0.2, 0.95, up));
          vec2 p = d.xz / (up + 0.12) * 1.5;
          float cloud = smoothstep(0.5, 0.78, fbm(p + 3.0)) * smoothstep(0.03, 0.22, up);
          c = mix(c, vec3(0.97, 0.96, 0.94) - 0.12 * fbm(p * 2.0), cloud * 0.75);
          c += vec3(1.0, 0.88, 0.66) * (pow(glow, 900.0) * 1.5 + pow(glow, 12.0) * 0.16);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  )
  dome.renderOrder = -1
  dome.frustumCulled = false

  const light = new DirectionalLight('#fff0d8', 3.1)
  light.castShadow = true
  light.shadow.mapSize.setScalar(SHADOW_SIZE)
  light.shadow.bias = -0.0004
  light.shadow.normalBias = 0.12
  const shadow = light.shadow.camera
  shadow.left = shadow.bottom = -SHADOW_REACH
  shadow.right = shadow.top = SHADOW_REACH
  shadow.near = 1
  shadow.far = 900
  scene.add(dome, light, light.target, new HemisphereLight('#c4dcf0', '#8f8468', 1.35))

  return {
    /** Keep the dome on the camera and the shadow box on the player, snapped so shadow edges do not crawl. */
    follow(camera: Vector3, x: number, z: number) {
      dome.position.copy(camera)
      const step = (SHADOW_REACH * 2) / SHADOW_SIZE * 8
      light.target.position.set(Math.round(x / step) * step, 0, Math.round(z / step) * step)
      light.position.copy(light.target.position).addScaledVector(SUN, 500)
      light.target.updateMatrixWorld()
    },
  }
}
