import { defineConfig } from 'vite'

// Link previews need the full address of their picture. Vercel gives its builds the production domain.
const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
process.env.VITE_SITE = host ? `https://${host}` : ''

export default defineConfig({
  base: './', // plain static files, servable from any path
  // The worker's imports are invisible to Vite's first scan; without this a cold start reloads mid-load.
  optimizeDeps: { include: ['fflate', 'meshoptimizer/decoder'] },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
})
