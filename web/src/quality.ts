/**
 * How much to draw. Phones and tablets get a lighter version of the same picture: they have a tenth of a laptop's
 * graphics power and heat up, and their screens are too small to show the difference.
 */
const handheld = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

export const QUALITY = handheld
  ? { handheld: true, mirror: [512, 288], tiles: 700, maxTiles: 56, relief: 150, plants: 0.75 }
  : { handheld: false, mirror: [1024, 576], tiles: 900, maxTiles: 80, relief: 210, plants: 1 }
