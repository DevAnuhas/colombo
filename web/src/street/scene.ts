/** Placement data from pipeline/06_street_life.py: flat integer lists, positions in decimetres, angles in 1/256 turns. */
export interface SceneData {
  /** x, z, species, scale in %, turn */
  trees: number[]
  /** x, z, turn of the arm, centimetres a bridge or flyover lifts it */
  lamps: number[]
  /** x, z, turn towards the road, 1 when there is room for a shelter */
  stops: number[]
  /** x, z */
  bollards: number[]
  /** x, z, row from the wall outwards, random byte */
  rocks: number[]
  /** from node, to node, one-way (2 on a roundabout), rank 0..2, width, then x, z pairs */
  roads: number[][]
  /** Lanes along and against each road, two numbers per road. */
  lanes: number[]
  /** Flyovers: the number of the road, then the height in centimetres at each of its points. */
  raised: number[][]
  /** What holds the flyovers up: x, z, turn, height in centimetres, half the width of the carriageway */
  piers: number[]
  /** Turns that are not allowed: runs of two or three roads nobody may drive one after the other. */
  banned: number[][]
  /** One list per set of traffic lights: number of phases, then road, end (1 for traffic towards its last point), distance along it, phase */
  lights: number[][]
  /** x, z, turn of the traffic it faces, set of lights, phase, reach of the arm over the road or 0 */
  poles: number[]
  /** x, z, turn of the traffic it faces, 0 for one way and 1 for no entry */
  signs: number[]
  /** Outlines for the minimap: rings as x, z pairs in whole metres, holes included. */
  map: Record<'sea' | 'lake' | 'green', number[][]>
}
export const TURN = (Math.PI * 2) / 256

export async function loadScene(url: string): Promise<SceneData> {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`Street data did not load (${response.status}).`)
  return new Response(response.body.pipeThrough(new DecompressionStream('deflate-raw'))).json()
}
