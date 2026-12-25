/** What people call the area around a point. */
const districts: [name: string, x: number, z: number][] = [
  ['Galle Face', 60, 330], ['Galle Face', 170, 700], ['Fort', -250, -450], ['Fort', 80, -620], ['Fort', 380, -800], ['Pettah', 720, -1150], ['Pettah', 1080, -1050], ['Hulftsdorp', 1720, -1150],
  ['Lotus Tower', 1430, -20], ['Slave Island', 560, 380], ['Slave Island', 780, 760], ['Beira Lake', 1090, 1080], ['Union Place', 1420, 860], ['Panchikawatta', 1800, -330], ['Maradana', 2060, 260],
  ['Kollupitiya', 480, 1180], ['Kollupitiya', 470, 1650], ['Marine Drive', 440, 2050], ['Marine Drive', 550, 2450],
]
export const districtAt = (x: number, z: number) => districts.reduce((a, b) => (Math.hypot(b[1] - x, b[2] - z) < Math.hypot(a[1] - x, a[2] - z) ? b : a))[0]
