// Everything the Blender scripts start from. Skips what is already in data/models.
// The people come from Quaternius' Universal Base Characters (Source), which has no direct link: unpack it to data/models/people.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const out = fileURLToPath(new URL('../../data/models/', import.meta.url))
mkdirSync(out, { recursive: true })

/** Sketchfab models under CC BY 4.0, from their mirror in Objaverse. Keep the credits in web/public/credits.html in step. */
const models = [
  '000-011/22f4f16b3d30497b827b74c5a2931099', // Tuk Tuk by Hariharan
  '000-125/055ff8a21b8d4d279debca089e2fafcd', // Modern Hatchback by Daniel Zhabotinsky
  '000-107/7fd6e15785fa4aa9bfd6e31eb7c97ba6', // Generic sedan 2010 by Daniel Zhabotinsky
  '000-032/5c0007c0c6ed4d298b8c80646efa09d2', // Suzuki Carry Minivan by ProPolyModels
  '000-154/14fe03d792914d51b6c6250b393c44fd', // Generic Town Bus by own.guest
  '000-022/7f658ba5c8e045d08969753abc88b903', // Vespa by idth006
  '000-129/693e83d86e1e4e5b95e4314dbdd95d40', // Motorcycle by Silas6
]
/** Quaternius' Universal Animation Library 1 and 2, CC0. */
const clips = { ual1: 'universal_animation_librarystandard.zip', ual2: 'universal_animation_library_2standard.zip' }

async function download(url, file) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  writeFileSync(`${file}.part`, Buffer.from(await response.arrayBuffer()))
  renameSync(`${file}.part`, file)
  console.log('fetched', file.slice(out.length))
}
await Promise.all([
  ...models.map(async (path) => {
    const file = `${out}${path.split('/')[1].slice(0, 8)}.glb`
    if (!existsSync(file)) await download(`https://huggingface.co/datasets/allenai/objaverse/resolve/main/glbs/${path}.glb`, file)
  }),
  ...Object.entries(clips).map(async ([folder, zip]) => {
    if (existsSync(`${out}${folder}`)) return
    await download(`https://opengameart.org/sites/default/files/${zip}`, `${out}${zip}`)
    execFileSync('unzip', ['-q', '-o', `${out}${zip}`, '-d', `${out}${folder}`])
  }),
])
if (!existsSync(`${out}people`)) console.warn('No people without Universal Base Characters (Source): unpack it to data/models/people.')
