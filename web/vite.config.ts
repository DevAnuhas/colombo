import { defineConfig } from 'vite'

export default defineConfig({
  base: './', // plain static files, servable from any path
  // The worker's imports are invisible to Vite's first scan; without this a cold start reloads mid-load.
  optimizeDeps: { include: ['fflate', 'meshoptimizer/decoder'] },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
})
