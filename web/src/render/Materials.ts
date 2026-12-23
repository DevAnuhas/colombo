import { LAYERS, SIZE } from '../world/layers'

// Pack the CC0 WebPs straight into the existing two GPU arrays. Keep normal and
// ARM data out of alpha until after canvas readback to avoid premultiplication.
export const scans = ['asphalt', 'concrete', 'paving', 'plaster', 'glass'] as const
export async function loadScans(base: string, albedo: Uint8Array, normal: Uint8Array) {
  const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!
  async function pixels(name: string) {
    const response = await fetch(new URL(name + '.webp', base))
    const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' })
    ctx.drawImage(bitmap, 0, 0, SIZE, SIZE)
    bitmap.close()
    return ctx.getImageData(0, 0, SIZE, SIZE).data
  }
  await Promise.all(
    scans.map(async (name) => {
      const [rgb, n, arm] = await Promise.all([pixels(name), pixels(name + '-normal'), pixels(name + '-arm')])
      const offset = LAYERS.indexOf(name) * rgb.length
      albedo.set(rgb, offset)
      for (let i = 0; i < rgb.length; i += 4) {
        const dest = offset + i
        albedo[dest + 3] = rgb[i + 1]
        normal[dest] = n[i]
        normal[dest + 1] = 255 - n[i + 1]
        normal[dest + 2] = arm[i + 1]
        normal[dest + 3] = arm[i]
      }
    }),
  )
}
