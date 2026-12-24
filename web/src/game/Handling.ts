export const handling = {
  // Metres as built by pipeline/models: a vehicle is `2 * (radius + span)` long and `2 * radius` wide.
  tuktuk: { label: 'Tuk-tuk', mass: 430, force: 1806, max: 15, base: 1.98, radius: 0.7, span: 0.62, lock: 0.6 },
  hatch: { label: 'Hatchback', mass: 1080, force: 6850, max: 34, base: 2.42, radius: 0.86, span: 1.06, lock: 0.6 },
  sedan: { label: 'Sedan', mass: 1320, force: 8200, max: 36, base: 2.73, radius: 0.86, span: 1.38, lock: 0.59 },
  van: { label: 'Van', mass: 1000, force: 4500, max: 25, base: 1.85, radius: 0.76, span: 0.92, lock: 0.55 },
  'ctb-bus': { label: 'CTB bus', mass: 9700, force: 26400, max: 21, base: 5.6, radius: 1.26, span: 4.17, lock: 0.74 },
  scooter: { label: 'Scooter', mass: 175, force: 1080, max: 23, base: 1.34, radius: 0.37, span: 0.53, lock: 0.55 },
  police: { label: 'Police bike', mass: 300, force: 2300, max: 41, base: 1.54, radius: 0.42, span: 0.53, lock: 0.55 },
}
export type Kind = keyof typeof handling
/** On two wheels: it leans into a bend, and whoever rides it shows. */
export const bike = (kind: Kind) => kind === 'scooter' || kind === 'police'
export type Spec = (typeof handling)[Kind]
export interface Driver {
  x: number
  /** Height of the bridge or flyover it is on. */
  y?: number
  z: number
  heading: number
  speed: number
  steer: number
  braking: boolean
}
/**
 * What is under a point: how far a bridge lifts the street, and how much higher the ground is than the street. `near` is
 * how high the thing itself is: on a flyover it stands on the deck, below one on the street.
 */
export interface Ground { rise(x: number, z: number, near: number | undefined): number; height(x: number, z: number, near: number | undefined): number }
export type Car = Driver & { kind: Kind; color: string }
export const paint = '#cb241f'
