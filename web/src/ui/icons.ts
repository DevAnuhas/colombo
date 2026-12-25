/** Signs for the maps and the HUD, drawn on a grid of 24. */
import type { Icon } from '../game/Jobs'

const star = 'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.5-5.9-3.1-5.9 3.1 1.2-6.5L2.5 9.5l6.6-.9z'
export const signs: Record<Icon, { d: string; fill: string; ink: string; label: string }> = {
  fares: { d: 'M5 11l1.6-4.6C6.9 5.5 7.7 5 8.6 5h6.8c.9 0 1.7.5 2 1.4L19 11v6.5h-2.2a1.9 1.9 0 0 1-3.8 0h-2a1.9 1.9 0 0 1-3.8 0H5zm2.4-.4h9.2l-1.2-3.5H8.6z', fill: '#ffc23d', ink: '#241a05', label: 'Tuk-tuk fares' },
  race: { d: 'M6 3.5h1.8v17H6zM8.8 4.5h4v3.6h-4zM12.8 8.1h4v3.6h-4zM16.8 4.5h2.4v3.6h-2.4zM8.8 11.7h4v-3.6h-4z', fill: '#ffc23d', ink: '#241a05', label: 'Race' },
  order: { d: 'M15.5 4a5 5 0 0 0-4.7 6.7l-7 7a1.7 1.7 0 0 0 2.5 2.5l7-7A5 5 0 0 0 20 8.5l-3 1.7-2.6-1.6v-3z', fill: '#ffc23d', ink: '#241a05', label: 'Car order' },
  bag: { d: 'M8.5 7V5.8C8.5 4.8 9.3 4 10.3 4h3.4c1 0 1.8.8 1.8 1.8V7H19a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 7zm1.8 0h3.4V5.8h-3.4z', fill: '#ffc23d', ink: '#241a05', label: 'Pickup' },
  goal: { d: '', fill: '#ff5fa2', ink: '#fff', label: 'Destination' },
  person: { d: 'M12 4a2.9 2.9 0 1 1 0 5.8A2.9 2.9 0 0 1 12 4zm-5 15.5c0-4.6 2-7.8 5-7.8s5 3.2 5 7.8z', fill: '#3fe0c0', ink: '#06241e', label: 'Passenger' },
  gate: { d: '', fill: '#ffc23d', ink: '#241a05', label: 'Checkpoint' },
  car: { d: 'M4.5 12l1.7-4.4c.3-.9 1.1-1.4 2-1.4h7.6c.9 0 1.7.5 2 1.4l1.7 4.4v5.6h-2.6V16H7.1v1.6H4.5zm3-1h9l-1-2.7H8.5z', fill: '#ff5fa2', ink: '#2a0716', label: 'Car' },
  atm: { d: 'M10.7 3.5h2.6v2c1.9.4 3.2 1.6 3.4 3.5h-2.6c-.2-.9-.9-1.4-2.1-1.4-1.2 0-2 .5-2 1.4 0 .8.7 1.1 2.4 1.5 2.8.6 4.7 1.4 4.7 4 0 2-1.4 3.4-3.8 3.8v2.2h-2.6v-2.2c-2.4-.4-3.8-1.8-4-4h2.7c.2 1.2 1.1 1.8 2.6 1.8s2.3-.6 2.3-1.5c0-1-.8-1.3-2.7-1.7-2.6-.6-4.4-1.4-4.4-3.9 0-1.9 1.3-3.2 3.5-3.6z', fill: '#6fe08a', ink: '#08240f', label: 'Cash machine' },
  ammo: { d: 'M9 20.5V11c0-3.2 1.2-5.8 3-7.5 1.8 1.7 3 4.300 3 7.500v9.500zm0-3h6v-1.600H9z', fill: '#ff8a5c', ink: '#2b0f04', label: 'Ammunition' },
  hospital: { d: 'M9.600 4h4.800v5.600H20v4.800h-5.600V20H9.600v-5.600H4V9.600h5.600z', fill: '#fff', ink: '#d6283b', label: 'Hospital' },
  station: { d: star, fill: '#4f86ff', ink: '#fff', label: 'Police station' },
  pin: { d: 'M12 3a6 6 0 0 1 6 6c0 4.200-6 11.500-6 11.500S6 13.200 6 9a6 6 0 0 1 6-6zm0 3.700a2.300 2.300 0 1 0 0 4.600 2.300 2.300 0 0 0 0-4.600z', fill: '#ff5fa2', ink: '#fff', label: 'Your pin' },
}

const paths = new Map<string, Path2D>()
const path = (d: string) => { let p = paths.get(d); if (!p) paths.set(d, (p = new Path2D(d))); return p }

/** Put a sign on a canvas, `r` pixels around its middle. */
export function stamp(c: CanvasRenderingContext2D, icon: Icon, x: number, y: number, r: number) {
  const { d, fill, ink } = signs[icon]
  if (!d) r *= 0.72
  c.beginPath()
  c.arc(x, y, r + 1.5, 0, 7)
  c.fillStyle = 'rgb(12 13 24 / 0.85)'
  c.fill()
  c.beginPath()
  c.arc(x, y, r, 0, 7)
  c.fillStyle = fill
  c.fill()
  if (!d) return
  c.save()
  c.translate(x, y)
  c.scale(r / 15, r / 15)
  c.translate(-12, -12)
  c.fillStyle = ink
  c.fill(path(d), 'evenodd')
  c.restore()
}
export const svg = (d: string, size = 24) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${d}"/></svg>`
export const glyphs = {
  heart: 'M12 20.300C6.300 15.900 3.500 12.800 3.500 9.100A4.600 4.600 0 0 1 8.100 4.500c1.600 0 3 .800 3.900 2.100.900-1.300 2.300-2.100 3.900-2.100a4.600 4.600 0 0 1 4.600 4.600c0 3.700-2.800 6.800-8.500 11.200z',
  bolt: 'M13.500 2.500L5 13.500h5.500L9.500 21.500 19 9.800h-6z',
  star,
  bank: 'M12 3l9 4.800v1.700H3V7.800zM5 11h2.600v6H5zm5.700 0h2.600v6h-2.600zm5.700 0H19v6h-2.600zM3.500 18.500h17V21h-17z',
  wallet: 'M4.500 6h14A1.500 1.500 0 0 1 20 7.500V9h-4.500a3 3 0 0 0 0 6H20v1.500a1.500 1.500 0 0 1-1.500 1.500h-14A1.500 1.500 0 0 1 3 16.500v-9A1.500 1.500 0 0 1 4.500 6zm11 4.500H21v3h-5.500a1.500 1.500 0 0 1 0-3z',
  pistol: 'M2.500 7h18v4.200h-6.800l-.700 2.300H9.600L8 19H3.600l2-7.800H2.500zm8.200 4.500l-.300 1h1.300l.300-1z',
  pause: 'M7 5h3.500v14H7zM13.500 5H17v14h-3.500z',
  phone: 'M7 3.500l3 3.500-1.700 2.500c.900 2.200 3 4.300 5.200 5.200L16 13l3.500 3-1.500 4c-7 0-14-7-14-14z',
}
