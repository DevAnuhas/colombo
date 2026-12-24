/** Named buildings with a footprint in pipeline/overrides/heroes.json. */
import { altair, cinnamonLakeside, cinnamonLife, cityCentre, grandHyatt, twinPeaks } from './beira'
import { sambodhi, supremeCourt, townHall } from './civic'
import { bankOfCeylon, cargills, clockTower, fortStation, grandOriental, oldParliament, worldTradeCentre } from './fort'
import { galleFaceHotel, itcRatnadipa, oneGalleFace, tajSamudra } from './galleFace'
import { lotusTower } from './lotusTower'
import type { Hero } from '../../tiles/format'
import { middle, placeOf, type Landmark, type P2, type Site } from './site'
import { BLOCKS } from './towers'

const LANDMARKS: Record<string, Landmark> = {
  lotus_tower: lotusTower, itc_ratnadipa: itcRatnadipa, one_galle_face: oneGalleFace, hotel: galleFaceHotel, taj_samudra: tajSamudra,
  altair, city_centre: cityCentre, cinnamon_life: cinnamonLife, twin_peaks: twinPeaks, grand_hyatt: grandHyatt, cinnamon_lakeside: cinnamonLakeside,
  wtc: worldTradeCentre, bank_of_ceylon: bankOfCeylon, parliament: oldParliament, clock_tower: clockTower, cargills, grand_oriental: grandOriental, station: fortStation,
  town_hall: townHall, supreme_court: supremeCourt, sambodhi,
}

/** Everything to build, with the point it stands on. */
export function* landmarks(heroes: Record<string, Hero>): Generator<{ name: string; at: P2; draw: (s: Site) => void }> {
  for (const [name, draw] of Object.entries(LANDMARKS)) {
    const place = placeOf(heroes[name])
    yield { name, at: place.at, draw: (s) => draw(s, place) }
  }
  for (const [name, pieces] of Object.entries(heroes.blocks.parts)) {
    const rings = pieces.map(({ ring }) => ring), draw = BLOCKS[name]
    if (!draw) throw new Error(`heroes.json lists ${name}, which nothing draws`)
    yield { name, at: middle(rings[0]), draw: (s) => draw(s, rings) }
  }
}
