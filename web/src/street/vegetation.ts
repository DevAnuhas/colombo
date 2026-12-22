/** Every tree and shrub: a few models per species, spread over all placements and thinned with distance. */
import type { Scene } from 'three'
import { QUALITY } from '../quality'
import type { Collision } from '../ride/Collision'
import { createPlantMaterials, mango, palm, rainTree, random, shrub } from '../world/plants'
import { place, Scatter } from '../world/Scatter'
import { TURN, type SceneData } from './scene'

const SPECIES = [ // in the order of the pipeline's species codes
  { make: palm, variants: 3, until: [42, 135, 1250], radius: 7, lift: 8, trunk: 0.26 },
  { make: rainTree, variants: 2, until: [38, 120, 1000], radius: 9, lift: 7, trunk: 0.5 },
  { make: mango, variants: 2, until: [38, 120, 1000], radius: 6, lift: 6, trunk: 0.32 },
  { make: shrub, variants: 1, until: [24, 70, 240], radius: 1.5, lift: 1, trunk: 0 },
]

export function plantTrees(scene: Scene, { trees }: SceneData, collision: Collision) {
  const { material, depth, time } = createPlantMaterials(), scatters: Scatter[] = [], posts: number[] = []
  SPECIES.forEach((s, code) => {
    const spots: number[][] = Array.from({ length: s.variants }, () => [])
    for (let i = 0; i < trees.length; i += 5) if (trees[i + 2] === code) spots[(trees[i] * 7 + trees[i + 1] * 13 + 1e6) % s.variants].push(i)
    spots.forEach((at, variant) => {
      const matrices = new Float32Array(at.length * 16)
      at.forEach((i, k) => {
        const x = trees[i] / 10, z = trees[i + 1] / 10, scale = trees[i + 3] / 100, R = random(i)
        place(matrices, k, x, 0.12, z, trees[i + 4] * TURN, scale, 0.92 + R() * 0.22)
        if (s.trunk) posts.push(x, z, s.trunk * scale)
      })
      scatters.push(new Scatter(scene, matrices, s.until.map((until, detail) => ({ geometry: s.make(variant + 1, detail), material, depth, until: until * QUALITY.plants, mirrored: detail === 2 })), s.radius, s.lift))
    })
  })
  collision.addPosts('trees', posts)
  return { scatters, time }
}
