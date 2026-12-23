import { readdirSync, statSync } from 'node:fs'
import { defineConfig } from 'vite'

// Link previews need the full address of their picture. Vercel gives its builds the production domain.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
process.env.VITE_SITE = host ? `https://${host}` : ''

// Inventory only files actually deployed. No optional 404s on static hosts.
const assets = new URL('./public/assets/', import.meta.url)
const models = Object.fromEntries(
  readdirSync(assets, { recursive: true })
    .filter((file) => file.endsWith('.glb'))
    .map((file) => [file.replaceAll('\\', '/'), statSync(new URL(file, assets)).mtimeMs.toString(36)]),
)

export default defineConfig({
  define: { __MODELS__: JSON.stringify(models) },
  base: './', // plain static files, servable from any path
  // The worker's imports are invisible to Vite's first scan; without this a cold start reloads mid-load.
  optimizeDeps: { include: ['fflate', 'meshoptimizer/decoder'] },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'three', test: /three\/build\// }] } },
    },
  },
})
