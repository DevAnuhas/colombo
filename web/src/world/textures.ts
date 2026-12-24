import { CanvasTexture, DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type WebGLRenderer } from 'three'
import { LETTERS, SIGNS } from '../kit/styles'
import { LAYERS, SIZE } from './layers'

export interface Library { albedo: DataArrayTexture; normal: DataArrayTexture; signs: CanvasTexture }

/** GLSL constants for the layer numbers, e.g. L_ASPHALT. */
export const LAYER_DEFINES = LAYERS.map((name, i) => `#define L_${name.toUpperCase()} ${i}.0`).join('\n')

export async function createLibrary(renderer: WebGLRenderer): Promise<Library> {
  const worker = new Worker(new URL('./textures.worker.ts', import.meta.url), { type: 'module' })
  const data = await new Promise<{ albedo: Uint8Array<ArrayBuffer>; normal: Uint8Array<ArrayBuffer> }>((resolve, reject) => {
    worker.onmessage = (e) => resolve(e.data)
    worker.onerror = (e) => reject(new Error(`texture worker: ${e.message}`))
    worker.postMessage(new URL('assets/textures/', document.baseURI).href)
  })
  worker.terminate()
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  const array = (pixels: Uint8Array<ArrayBuffer>, colour: boolean) => {
    const t = new DataArrayTexture(pixels, SIZE, SIZE, LAYERS.length)
    t.colorSpace = colour ? SRGBColorSpace : NoColorSpace
    t.wrapS = t.wrapT = RepeatWrapping
    t.magFilter = LinearFilter
    t.minFilter = LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = anisotropy
    t.needsUpdate = true
    return t
  }
  const signs = signAtlas()
  signs.anisotropy = anisotropy
  return { albedo: array(data.albedo, true), normal: array(data.normal, false), signs }
}

/** Invented shop names in the three languages Colombo's streets are signed in. */
const NAMES: [string, string?][] = [
  ['NEW LANKA TEXTILES', 'නිව් ලංකා  ·  நியூ லங்கா'], ['SRI MURUGAN STORES', 'ஸ்ரீ முருகன்'], ['CITY HARDWARE', 'සිටි හාඩ්වෙයාර්'], ['ROYAL TEA CENTRE', 'තේ  ·  தேநீர்'], ['ISLAND ELECTRICALS'],
  ['SARAS SAREES', 'சாரீஸ்'], ['PEARL JEWELLERS', 'රන් ආභරණ  ·  தங்க நகைகள்'], ['OCEAN PHARMACY', 'ඔසුසල  ·  மருந்தகம்'], ['COLOMBO SPICE CO.', 'කුළුබඩු'], ['SUNRISE HOTEL', 'හෝටලය'], ['KOTTU HOUSE', 'කොත්තු  ·  கொத்து'],
  ['LUCKY MOBILE', 'ලකී'], ['NATIONAL BOOKS', 'පොත්  ·  புத்தகங்கள்'], ['A.R. TRADERS', 'வர்த்தகர்'], ['GOLDEN BAKERY', 'බේකරි  ·  பேக்கரி'], ['VISION OPTICIANS'], ['METRO TAILORS', 'தையல்'], ['PALM JUICE BAR', 'බීම'],
  ['LAKSHMI IMPORTS', 'லக்ஷ்மி'], ['STAR WATCH WORKS'], ['HARBOUR AGENCIES'], ['ASIAN LUGGAGE', 'බෑග්'], ['PETTAH PLASTICS', 'ප්ලාස්ටික්'], ['CEYLON GEMS', 'මැණික්  ·  இரத்தினங்கள்'],
]
/** What the food stalls on Galle Face sell. */
const SNACKS: [string, string?][] = [
  ['ISSO WADE', 'ඉස්සෝ වඩේ'], ['KING COCONUT', 'තැඹිලි'], ['HOT KOTTU', 'කොත්තු'], ['SEA BREEZE GRILL'], ['DEVILLED CRAB', 'கடல் உணவு'], ['ICE CREAM', 'අයිස්ක්‍රීම්'], ['PANI PURI'], ['SUNSET SNACKS', 'කෑම'],
]
const BOARDS = [['#b3202a', '#fff'], ['#f2c21a', '#1c1c1c'], ['#0d4f8b', '#fff'], ['#f4f1e8', '#b3202a'], ['#0c6b45', '#fff'], ['#1c1c20', '#f2c21a'], ['#e36f1e', '#fff'], ['#f4f1e8', '#0d4f8b'], ['#5b1e63', '#ffe9b0']]

function signAtlas() {
  const { across: cols, down: rows } = SIGNS, w = 512, h = 128
  const canvas = document.createElement('canvas')
  canvas.width = cols * w
  canvas.height = rows * h
  const ctx = canvas.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let i = 0; i < SIGNS.shop + SIGNS.stall; i++) {
    const x = (i % cols) * w, y = Math.floor(i / cols) * h, [name, local] = SNACKS[i - SIGNS.shop] ?? NAMES[i % NAMES.length], [back, ink] = BOARDS[(i * 5 + (i >> 3)) % BOARDS.length]
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    ctx.fillStyle = back
    ctx.fillRect(x, y, w, h)
    if (i % 3 === 1) { ctx.fillStyle = ink; ctx.globalAlpha = 0.18; ctx.fillRect(x, y + h * 0.7, w, h * 0.3); ctx.globalAlpha = 1 }
    if (i % 4 === 2) { ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(x + 54, y + h / 2, 36, 0, 7); ctx.fill(); ctx.fillStyle = back; ctx.font = '700 40px Arial'; ctx.fillText(name[0], x + 54, y + h / 2 + 2) }
    const left = i % 4 === 2 ? 100 : 12, middle = x + (left + w - 12) / 2, room = w - 12 - left
    ctx.fillStyle = ink
    ctx.font = `${i % 2 ? '800' : '700'} ${local ? 54 : 64}px ${i % 5 === 0 ? 'Georgia, serif' : 'Arial, sans-serif'}`
    ctx.fillText(name, middle, y + (local ? h * 0.36 : h * 0.52), room)
    if (local) { ctx.font = '600 40px "Noto Sans Sinhala", "Noto Sans Tamil", "Sinhala MN", "Tamil MN", sans-serif'; ctx.fillText(local, middle, y + h * 0.76, room) }
    ctx.strokeStyle = 'rgba(0,0,0,.35)'
    ctx.lineWidth = 5
    ctx.strokeRect(x + 2, y + 2, w - 4, h - 4)
    ctx.restore()
  }
  LETTERS.forEach((name, i) => {
    const k = SIGNS.shop + SIGNS.stall + i, x = (k % cols) * w, y = Math.floor(k / cols) * h
    ctx.fillStyle = '#000'
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = '#fff'
    ctx.font = '700 118px Arial, sans-serif'
    const size = Math.min(118, (118 * (w - 16)) / ctx.measureText(name).width)
    ctx.font = `700 ${size}px Arial, sans-serif`
    ctx.fillText(name, x + w / 2, y + h / 2 + size * 0.05)
  })
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
