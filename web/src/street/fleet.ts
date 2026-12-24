import { handling, type Kind as VehicleKind } from '../game/Handling'

/** What the ambient traffic is made of. */
export interface Kind {
  name: VehicleKind
  count: number
  /** Distance between axles, half length and half width in metres. */
  base: number
  long: number
  wide: number
  /** Top speed factor and smallest road rank it uses. */
  pace: number
  rank: number
  colors: string[]
}
const kind = (name: VehicleKind, count: number, pace: number, rank: number, colors: string[]): Kind => {
  const { base, radius, span } = handling[name]
  return { name, count, base, long: radius + span, wide: radius, pace, rank, colors }
}

/** 60 vehicles in the mix Colombo has. */
export const createFleet = () => [
  kind('tuktuk', 25, 0.86, 0, ['#b01818', '#0f6a35', '#1547a0', '#d9a012', '#1b1c1f', '#b01818', '#0f6a35']),
  kind('ctb-bus', 9, 0.8, 1, ['#ffffff']),
  kind('hatch', 9, 1, 0, ['#e9ebea', '#b9bfc3', '#7d0f16', '#2d6a8e', '#e9ebea', '#8d9398']),
  kind('sedan', 8, 1, 0, ['#c3c8cb', '#22262b', '#e9ebea', '#23406b', '#5b6166']),
  kind('van', 9, 0.95, 0, ['#eeeeea', '#eeeeea', '#a9aeb0', '#2d3f52']),
]
