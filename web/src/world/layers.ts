/** The surface library: one texture array layer per material. */
export const LAYERS = ['asphalt', 'paving', 'grass', 'sand', 'earth', 'plaster', 'concrete', 'stone', 'tile', 'sheet', 'gravel', 'brick'] as const
export type Layer = (typeof LAYERS)[number]
export const SIZE = 512
