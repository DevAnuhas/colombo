/** Facade grammar shared by the geometry kit (worker) and the facade shader, so ledges land on the painted floors. */

export const STYLE = { plaster: 1, glass: 2, ribbon: 3, shop: 4, shed: 5, colonial: 6, balcony: 7, stall: 8 } as const

/** Storey height, ground storey height and window spacing in metres. */
export const GRAMMAR: Record<number, { floor: number; ground: number; pitch: number }> = {
  [STYLE.plaster]: { floor: 3.2, ground: 3.4, pitch: 3.0 },
  [STYLE.glass]: { floor: 3.9, ground: 5.2, pitch: 1.5 },
  [STYLE.ribbon]: { floor: 3.6, ground: 4.4, pitch: 3.2 },
  [STYLE.shop]: { floor: 3.3, ground: 4.0, pitch: 2.7 },
  [STYLE.shed]: { floor: 9, ground: 9, pitch: 6 },
  [STYLE.colonial]: { floor: 4.3, ground: 4.9, pitch: 3.5 },
  [STYLE.balcony]: { floor: 3.2, ground: 4.6, pitch: 4.4 },
  [STYLE.stall]: { floor: 3.2, ground: 3.4, pitch: 3.0 },
}

/** Surfaces that are not facades. Values share the byte with STYLE, so they start above it. */
export const SKIN = {
  blank: 20, concrete: 21, tile: 22, sheet: 23, slab: 24, awning: 25, sign: 26, condenser: 27, metal: 28, glass: 29,
  dark: 30, kerb: 31, stone: 32, wetSand: 33, steel: 34, rail: 35, letters: 36, lamp: 37,
} as const

/** Added to a facade style when the wall faces a street: the ground floor becomes shopfronts or an arcade. */
export const STREET = 64

export const EDGE = { street: 1, party: 2 } as const
export const ROOF = { flat: 0, tiled: 1, sheeted: 2, bare: 3 } as const

/** Names on landmarks, white on black in the sign atlas. */
export const LETTERS = [
  'HILTON', 'BANK OF CEYLON', 'CITY OF DREAMS', 'NAWALOKA', 'FORT RAILWAY STATION', 'SHANGRI-LA', 'ONE GALLE FACE', 'GALLE FACE HOTEL', 'GRAND ORIENTAL HOTEL', 'CARGILLS',
  'SEYLAN TOWERS', 'HNB', 'SAMPATH BANK', "PEOPLE'S BANK", 'GRAND HYATT', 'CINNAMON GRAND', 'CINNAMON LAKESIDE', 'TAJ SAMUDRA', 'GALADARI', 'ITC RATNADIPA',
] as const

/** Cells of the sign atlas, drawn in world/textures.ts: shop boards first, then food stalls, then LETTERS. */
export const SIGNS = { shop: 48, stall: 8, across: 4, down: 19 } as const

/** Whole storeys that exactly fill the wall, in millimetres because that is how the vertices carry them. */
export function storeys(style: number, base: number, top: number) {
  const { floor, ground } = GRAMMAR[style]
  const g = base > 2 ? 0 : top < ground + 2.2 ? top : ground
  const count = g >= top ? 0 : Math.max(1, Math.round((top - g) / floor))
  return { ground: Math.round(g * 1000), floor: count ? Math.round(((top - g) / count) * 1000) : 60000, count }
}
