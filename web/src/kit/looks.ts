/**
 * Facades of real buildings, read off photographs. Sizes are metres. A wall drawn with one of these keeps its own paint;
 * the look says how it is cut into bays and floors and what fills the openings. `landmark` in world/facade.glsl.ts draws them.
 */

/** Drawn over or instead of plain openings. */
export const PATTERN = {
  none: 0,
  /** Slanted members between the floors, a V in every bay. */
  zigzag: 1,
  /** Glass in patches of different tints, with heavy light lines wandering along the joints. */
  circuit: 2,
  /** Cladding in long planks of three shades. */
  planks: 3,
  /** Diamond lattice in front of dark floors, some diamonds filled with colour. */
  lattice: 4,
  /** Thin fins leaning across the glass. */
  slant: 5,
  /** Horizontal louvres with gaps, as on car parks. */
  louvres: 6,
  /** Upright slats with gaps. */
  slats: 7,
  /** Small square openings close together. */
  grille: 8,
  /** Bare floors and columns of a tower nobody finished. */
  frame: 9,
  /** Panel of glass in the paint of the wall, its uprights meeting where the panel narrows. */
  leaf: 10,
  /** Plain cladding with a rare small window. */
  plain: 11,
  /** Openings with a round head. */
  arch: 12,
} as const

export interface Look {
  glass: string
  /** Glazing bars, or the second colour of a pattern. */
  frame: string
  /** Distance between openings. */
  bay: number
  /** Wall left on either side of an opening, below it and above it. */
  side: number
  sill: number
  head: number
  /** How far the glass sits behind the wall. */
  depth: number
  /** Panes across and up in one opening, and the width of the bars between them. */
  across: number
  up: number
  bar: number
  /** 0 shows the room behind the glass, 1 mirrors the sky. */
  mirror: number
  /** How much neighbouring panes differ. */
  vary: number
  /** Share of the windows lit at night. */
  lit: number
  /** Coloured lamps after dark, in the colour of `frame`: along the uprights of a leaf, washing over plain cladding. */
  lamps: number
  pattern: number
}

const look = (o: Partial<Look>): Look => ({
  glass: '#2b3742', frame: '#8d9092', bay: 3.2, side: 0.7, sill: 0.9, head: 0.6, depth: 0.25, across: 2, up: 1, bar: 0.06, mirror: 0.45, vary: 0.25, lit: 0.2, lamps: 0, pattern: PATTERN.none, ...o,
})
const curtain = (o: Partial<Look>) => look({ bay: 1.6, side: 0, sill: 0, head: 0.35, depth: 0.06, across: 1, mirror: 0.85, ...o })

export const LOOKS = {
  /** Window in a plain wall, for plastered and tiled blocks. */
  punched: look({}),
  /** Small square windows close together: WTC flat sides, HNB. */
  square: look({ bay: 2.3, side: 0.55, sill: 1.1, head: 0.75, across: 1, depth: 0.35 }),
  /** Unbroken strips of glass between bands of cladding: WTC curves, Access Tower. */
  strips: look({ glass: '#3a6484', bay: 1.7, side: 0, sill: 1.45, head: 0.25, depth: 0.12, across: 1, mirror: 0.78, frame: '#4a6478', bar: 0.05 }),
  /** Deep loggias of apartment towers. */
  loggia: look({ bay: 4.4, side: 0.3, sill: 0.15, head: 0.45, depth: 1.3, across: 3, frame: '#3b3f42', mirror: 0.3, lit: 0.23 }),
  /** Hotel rooms: a wide dark window under a thin slab. */
  room: look({ bay: 3.8, side: 0.35, sill: 0.75, head: 0.4, depth: 0.7, across: 2, frame: '#4d4a45', mirror: 0.35, lit: 0.24 }),
  /** Bank of Ceylon: white tiles with a small dark window on every other one. */
  tiles: look({ glass: '#273038', bay: 2.1, side: 0.62, sill: 1.35, head: 0.75, across: 1, depth: 0.12, lit: 0.14 }),
  altairGrid: look({ glass: '#33424d', frame: '#aeb6ba', bay: 2.9, side: 0.55, sill: 0.8, head: 0.5, depth: 0.55, across: 2, mirror: 0.5 }),
  altairLean: look({ glass: '#3a4852', bay: 3.3, side: 0, sill: 0.3, head: 0.1, depth: 0.5, across: 1, mirror: 0.5, pattern: PATTERN.zigzag }),
  itc: curtain({ glass: '#3e6068', frame: '#c9d2d3', bay: 1.9, head: 0.55, bar: 0.05, vary: 0.35, pattern: PATTERN.slant, lit: 0.23, lamps: 1.5 }),
  /** Tall glass between stone piers, for ground floors people walk into. */
  shops: look({ glass: '#2b3a42', frame: '#33383b', bay: 7, side: 0.5, sill: 0, head: 0.8, depth: 0.5, across: 4, bar: 0.05, mirror: 0.35, lit: 0.95 }),
  /** Apartment floors: white slab edge, dark balcony, white pier. */
  homes: look({ glass: '#2c3942', frame: '#dfe1df', bay: 3.9, side: 0.42, sill: 0.95, head: 0.25, depth: 1.0, across: 2, bar: 0.06, mirror: 0.35, lit: 0.24 }),
  greenGlass: curtain({ glass: '#4f7f86', frame: '#b9c6c8', bay: 2.2, bar: 0.07 }),
  galleHomes: look({ glass: '#4d5a64', frame: '#23272b', bay: 3.4, side: 0.16, sill: 0.5, head: 0.35, depth: 0.45, across: 2, mirror: 0.6, lit: 0.23 }),
  galleOffice: look({ glass: '#2c343c', bay: 1.7, side: 0, sill: 1.0, head: 0.1, depth: 0.12, across: 1, mirror: 0.75, frame: '#1f2429', bar: 0.05 }),
  shangri: look({ glass: '#26313b', frame: '#1d2226', bay: 2.35, side: 0.5, sill: 0.5, head: 0.3, depth: 0.45, across: 1, mirror: 0.55, lit: 0.24 }),
  cityTower: curtain({ glass: '#7f96a2', frame: '#dfe6ea', bay: 1.75, head: 0.5, bar: 0.11, vary: 0.4 }),
  lattice: look({ glass: '#8b7d68', frame: '#ece8df', bay: 3.4, pattern: PATTERN.lattice }),
  circuit: curtain({ glass: '#2a475e', frame: '#dfe4e6', bay: 3.1, head: 0, bar: 0.04, vary: 0.5, mirror: 0.8, pattern: PATTERN.circuit, lit: 0.26 }),
  planks: look({ glass: '#857e73', frame: '#bba182', bay: 7, pattern: PATTERN.planks }),
  darkGlass: curtain({ glass: '#1d2830', frame: '#39454d', bay: 1.5, vary: 0.35 }),
  /** Navy glass of the hall under the Lotus Tower. */
  hall: curtain({ glass: '#274d7c', frame: '#2b343d', bay: 2.0, head: 0, bar: 0.07, vary: 0.5, mirror: 0.92, lit: 0.35 }),
  blueGlass: curtain({ glass: '#3b5f7f', frame: '#dfe3e4', bay: 1.75, head: 0.3, bar: 0.05, vary: 0.35 }),
  goldGlass: curtain({ glass: '#8d7642', frame: '#5b4d2e', bay: 1.8, vary: 0.3, bar: 0.05, mirror: 0.95, lit: 0.14 }),
  tealGrid: look({ glass: '#4c6d77', frame: '#cfd8da', bay: 3.0, side: 0.28, sill: 0.4, head: 0.3, depth: 0.25, across: 2, mirror: 0.75, vary: 0.45 }),
  tealGlass: curtain({ glass: '#2d5a62', frame: '#5f858b', bay: 1.5, vary: 0.5 }),
  /** Tan stone of the mall at One Galle Face. */
  travertine: look({ glass: '#b39d7c', frame: '#cdbb9d', bay: 7, pattern: PATTERN.planks }),
  louvres: look({ glass: '#23211f', bay: 6, pattern: PATTERN.louvres }),
  slats: look({ glass: '#1e1c1a', bay: 0.62, pattern: PATTERN.slats }),
  grille: look({ glass: '#2c2e2f', bay: 0.95, pattern: PATTERN.grille }),
  frame: look({ glass: '#1a1a19', bay: 5.2, side: 0.35, sill: 0.28, head: 0.02, depth: 3, lit: 0, pattern: PATTERN.frame }),
  /** Tall arched openings under a gallery. */
  arcade: look({ glass: '#1b1713', bay: 4.2, side: 0.65, sill: 0, head: 0.75, depth: 2.2, across: 3, mirror: 0.1, lit: 0.9, pattern: PATTERN.arch }),
  /** Shuttered window with a round head, for the Victorian fronts of Fort. */
  arched: look({ glass: '#23282a', frame: '#e5dfd0', bay: 3.3, side: 0.95, sill: 0.9, head: 0.75, depth: 0.3, across: 2, up: 3, bar: 0.06, mirror: 0.3, pattern: PATTERN.arch }),
  sash: look({ glass: '#262a2b', frame: '#d8d2c2', bay: 3.4, side: 1.02, sill: 0.85, head: 0.95, depth: 0.35, across: 2, up: 3, bar: 0.07, mirror: 0.3 }),
  petal: curtain({ frame: '#c0182c', bay: 1.32, head: 0, bar: 0.075, vary: 0.6, lit: 0, lamps: 3.4, pattern: PATTERN.leaf, mirror: 0.95 }),
  calyx: curtain({ frame: '#0c6a48', bay: 1.32, head: 0, bar: 0.05, vary: 0.2, lit: 0, lamps: 3, pattern: PATTERN.leaf, mirror: 0.6 }),
  stalk: look({ glass: '#15302a', frame: '#0fae62', bay: 3.1, side: 1.05, sill: 2.4, head: 2.5, depth: 0.2, across: 1, lit: 0, lamps: 0.5, pattern: PATTERN.plain }),
  gilded: look({ frame: '#ffb23c', bay: 1.4, lit: 0, lamps: 0.6, side: 0.7, pattern: PATTERN.plain }),
  dial: look({ frame: '#fff0cc', bay: 1.4, lit: 0, lamps: 0.5, side: 0.7, pattern: PATTERN.plain }),
} satisfies Record<string, Look>
export type LookName = keyof typeof LOOKS

/** Class numbers of landmark walls start here, above the street facades. */
export const LOOK = 128
const NAMES = Object.keys(LOOKS) as LookName[]
export const lookCode = (name: LookName) => LOOK + NAMES.indexOf(name)
/** One row of five texels per look, in the order `landmark` reads them. */
export const lookTable = () => NAMES.map((name) => LOOKS[name] as Look)
