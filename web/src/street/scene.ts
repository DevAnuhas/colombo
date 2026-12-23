/** Placement data from pipeline/06_street_life.py: flat integer lists, positions in decimetres, angles in 1/256 turns. */
export interface SceneData {
  /** x, z, species, scale in %, turn */
  trees: number[]
  /** x, z, turn of the arm, centimetres a bridge lifts it */
  lamps: number[]
  /** x, z, turn towards the road, 1 when there is room for a shelter */
  stops: number[]
  /** x, z */
  bollards: number[]
  /** x, z, row from the wall outwards, random byte */
  rocks: number[]
  /** from node, to node, one-way (2 on a roundabout), rank 0..2, width, then x, z pairs */
  roads: number[][]
  /** Outlines for the minimap: rings as x, z pairs in whole metres, holes included. */
  map: Record<'sea' | 'lake' | 'green', number[][]>
}
export const TURN = (Math.PI * 2) / 256

export async function loadScene(url: string): Promise<SceneData> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Street data did not load (${response.status}).`)
  return new Response(response.body.pipeThrough(new DecompressionStream('deflate-raw'))).json()
}
