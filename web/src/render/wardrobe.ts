import type { Body, Clip } from './Skeleton'

/** The people pipeline/models/people.py dresses, and which body they have. */
export const looks = {
  office: 'man', casual: 'man', polo: 'man', sarong: 'man', player: 'man', officer: 'man',
  saree: 'woman', frock: 'woman', kurta: 'woman', abaya: 'woman',
} satisfies Record<string, Body>
export type Look = keyof typeof looks
/** `street` is anybody, `wheel` who drives for a living or to work, `tuk` who drives a three-wheeler. */
export type Role = 'street' | 'wheel' | 'tuk'

export interface Persona {
  look: Look
  scale: number
  /** What the cloth is dyed: mostly the upper and the lower half. */
  dyes: [string, string]
  /** Multiplies the skin of the model. */
  skin: [number, number, number]
  gait: 'walk' | 'stroll'
  pause: Clip
}

const shirts = ['#dfe6ec', '#b9cfe2', '#e8e2d2', '#c5d6c4', '#d8c3cf', '#8fa9c4', '#f0efe9', '#cbb994']
const loud = ['#a93226', '#1f6f78', '#2a4d7c', '#d1892b', '#3f3f46', '#e6e0d3', '#4b7a47', '#7a3b5e', '#c9c3b4', '#1f2a44']
const denim = ['#35527a', '#24344f', '#4a6484', '#2b2f38'], slacks = ['#23262e', '#3a3d45', '#4b4236', '#5c5546', '#1f2a3d']
const silks = ['#a3204a', '#1e6b62', '#5b2a7a', '#c4622d', '#1f4f8a', '#8a1f2b', '#2f7d3f', '#d0a02c', '#b8447e'], blouses = ['#2d5a3c', '#5a1f2e', '#23355e', '#c49a3a', '#3b2350', '#e0d6c2']
const prints = ['#d9812e', '#2f7f86', '#b43a55', '#6a4a92', '#4a7a3a', '#c9b48a', '#2f4a7c'], leggings = ['#2a2a30', '#efe9dc', '#4a2230', '#1f2d44']
const scarves = ['#7b8fa8', '#2a2a30', '#b9a48f', '#7d5a68', '#d8d2c6', '#3f5a57']
const cloth: Record<Look, [string[], string[]]> = {
  office: [shirts, slacks],
  casual: [loud, denim],
  polo: [loud, ['#8a7a5c', '#5e5a4c', '#33405a', '#2b2d33', '#a39a86']],
  sarong: [shirts, ['#6b2438', '#23406b', '#2f5a3a', '#6a4a1f', '#4a2a5a']],
  player: [['#117c82'], ['#2c3b55']],
  officer: [['#ffffff'], ['#ffffff']],
  saree: [silks, blouses],
  frock: [['#f0ead8', '#d9a5a5', '#a9c4c9', '#f0efe9', '#8f5a6a', '#33405a'], ['#24507a', '#3a2a2a', '#7a2f3a', '#2f5a4a', '#c2b28f', '#25272e']],
  kurta: [prints, leggings],
  abaya: [scarves, ['#ffffff']],
}
const crowds: Record<Role, [Look, number][]> = {
  street: [['office', 20], ['casual', 21], ['polo', 13], ['sarong', 8], ['saree', 13], ['frock', 10], ['kurta', 9], ['abaya', 6]],
  wheel: [['office', 38], ['casual', 22], ['polo', 26], ['kurta', 7], ['frock', 7]],
  tuk: [['casual', 40], ['polo', 28], ['sarong', 16], ['office', 16]],
}

/** Always the same person for the same number, and never the next one for the next number. */
function dice(seed: number) {
  let n = Math.imul(seed ^ 0x5bd1e995, 0x2545f491)
  return () => {
    n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d)
    n = Math.imul(n ^ (n >>> 12), 0x297a2d39)
    n ^= n >>> 15
    return (n >>> 0) / 2 ** 32
  }
}

export function persona(seed: number, who: Role | 'player' | 'officer'): Persona {
  const roll = dice(seed), pick = <T>(list: readonly T[]) => list[Math.floor(roll() * list.length)]
  let look: Look
  if (who === 'player' || who === 'officer') look = who
  else {
    const crowd = crowds[who]
    let at = roll() * crowd.reduce((n, [, share]) => n + share, 0)
    look = crowd.find(([, share]) => (at -= share) < 0)?.[0] ?? crowd[0][0]
  }
  const [tops, bottoms] = cloth[look], man = looks[look] === 'man'
  // The models stand 1.83 and 1.78 metres tall; people in Colombo mostly do not.
  const scale = who === 'player' ? 0.965 : (man ? 0.93 : 0.895) * (0.955 + 0.09 * roll()), light = roll()
  return {
    look, scale,
    dyes: [pick(tops), pick(bottoms)],
    skin: who === 'player' ? [1.05, 1.03, 1] : [0.72 + 0.62 * light, 0.68 + 0.7 * light, 0.66 + 0.74 * light],
    gait: roll() < (man ? 0.35 : 0.7) ? 'stroll' : 'walk',
    pause: who === 'player' ? 'idle' : pick(['idle', 'idle', 'fold', 'phone', 'talk'] as const),
  }
}
