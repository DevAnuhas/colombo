import { Mesh, type Scene } from 'three'
import { along, bearing, distance, shoreRoad } from '../game/Roads'
import { TURN, type SceneData } from '../street/scene'
import { Model, modelMaterial } from '../world/model'

/** Add street-level detail to the otherwise distant southern road mesh. */
export function dressCoast(scene: Scene, street: SceneData) {
  const markings = new Model(),
    paint = { color: '#e3dfcd', rough: 0.8 }
  let lamp = 0,
    tree = 0
  for (let i = 1; i < shoreRoad.length; i++) {
    const a = shoreRoad[i - 1],
      b = shoreRoad[i],
      h = bearing(a, b),
      length = distance(a, b)
    const marine = a.z >= 1785
    for (let d = 4; d < length; d += 8) {
      const pt = along(a, h, d)
      if (pt.z < 1336) continue
      markings.box([0.12, 0.01, 3.8], [pt.x, 0.018, pt.z], paint, [0, -h, 0])
      if (pt.z > lamp) {
        lamp = pt.z + 30
        const v = along(pt, h, 0, -7.4)
        street.lamps.push(Math.round(v.x * 10), Math.round(v.z * 10), Math.round((h + Math.PI / 2) / TURN), 0)
      }
      if (marine && pt.z > tree) {
        tree = pt.z + 13
        const v = along(pt, h, 0, 8.9)
        street.trees.push(Math.round(v.x * 10), Math.round(v.z * 10), 0, 80 + (i % 5) * 6, Math.round(d * 4))
      }
    }
    if (marine)
      for (const s of [-1, 1]) {
        const v = along(a, h, length / 2, s * 5.8)
        markings.box([0.115, 0.01, length], [v.x, 0.02, v.z], paint, [0, -h, 0])
        const curb = along(a, h, length / 2, s * 6.8)
        markings.box([0.23, 0.18, length], [curb.x, 0.08, curb.z], { color: '#a9a599' }, [0, -h, 0])
      }
  }
  const lines = new Mesh(markings.build(), modelMaterial())
  lines.receiveShadow = true
  scene.add(lines)
}
