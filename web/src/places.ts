/** The landmarks: pins on the minimap and starting spots that frame each one through the windscreen. */
import type { Manifest } from './tiles/format'

export interface Place {
  /** Used in links: #beira-lake opens the app there. */
  slug: string
  name: string
  /** What to look at there, when the name does not say. */
  sight?: string
  pin: [x: number, z: number]
  /** Side of the pin its label goes on. */
  label: 'above' | 'below'
  /** The label starts at the pin, to stay clear of its neighbour on a small map. */
  aside?: boolean
  start: { x: number; z: number; heading: number }
}

const at = (x: number, z: number, degrees: number) => ({ x, z, heading: (degrees * Math.PI) / 180 })

/** The first one is where everybody starts. */
export const placesOf = ({ spawn }: Manifest): Place[] => [
  { slug: 'galle-face', name: 'Galle Face', pin: [75, 426], label: 'below', start: spawn },
  { slug: 'fort', name: 'Fort', sight: 'WTC', pin: [-110, -640], label: 'below', start: at(-353, -466, 55) },
  { slug: 'beira-lake', name: 'Beira Lake', sight: 'Seema Malaka', pin: [1059, 1120], label: 'above', aside: true, start: at(1124.1, 1102, -111) },
  { slug: 'pettah', name: 'Pettah', sight: 'Red Mosque', pin: [761, -1265], label: 'below', start: at(706.3, -1319.1, 151) },
  // As close as the whole tower still fits in the picture.
  { slug: 'lotus-tower', name: 'Lotus Tower', pin: [1471, -3], label: 'above', start: at(1187.8, 726.6, 25) },
]

/** The place somebody at x, z would say they are at, if any. */
export function placeNear(places: Place[], x: number, z: number) {
  const distance = ({ pin, start }: Place) => Math.min(Math.hypot(pin[0] - x, pin[1] - z), Math.hypot(start.x - x, start.z - z))
  const best = places.reduce((a, b) => (distance(b) < distance(a) ? b : a))
  return distance(best) < 400 ? best : undefined
}
