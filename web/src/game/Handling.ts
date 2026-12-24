export const handling = {
  tuktuk: { label: 'Tuk-tuk', mass: 430, force: 1806, max: 15, base: 2, radius: 0.75, span: 0.65, lock: 0.6 },
  sedan: { label: 'Sedan', mass: 1220, force: 7750, max: 36, base: 2.4, radius: 0.87, span: 1.04, lock: 0.59 },
  van: { label: 'Van', mass: 1830, force: 8200, max: 26, base: 2.7, radius: 0.91, span: 1.34, lock: 0.55 },
  'ctb-bus': { label: 'CTB bus', mass: 9700, force: 26400, max: 21, base: 6, radius: 1.25, span: 4.35, lock: 0.78 },
  scooter: { label: 'Scooter', mass: 175, force: 1080, max: 23, base: 1.28, radius: 0.37, span: 0.56, lock: 0.55 },
  police: { label: 'Police', mass: 1450, force: 11000, max: 41, base: 2.4, radius: 0.87, span: 1.04, lock: 0.61 },
}
export type Kind = keyof typeof handling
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
export type Car = Driver & { kind: Kind; color: string }
export const paint = '#cb241f'
