/**
 * How much to draw. Phones and tablets get a lighter version of the same picture: they have a tenth of a laptop's
 * graphics power and heat up, and their screens are too small to show the difference.
 */
const handheld = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false

export const QUALITY = handheld
  ? { sharpest: 1.5, coarsest: 0.75, shadowMap: 1024, shadowReach: 380, mirror: [512, 288], tiles: 700, maxTiles: 56, relief: 150, plants: 0.75 }
  : { sharpest: 2, coarsest: 1, shadowMap: 2048, shadowReach: 620, mirror: [1024, 576], tiles: 900, maxTiles: 80, relief: 210, plants: 1 }
