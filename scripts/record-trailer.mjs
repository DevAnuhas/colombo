// Films ?trailer=1 of the built app into trailer.mp4, frame by frame, so the video is smooth however slow the machine is.
// Usage: pnpm record-trailer (builds first). Needs ffmpeg.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { renameSync, rmSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { preview } from 'vite'

const SECONDS = 16
const LIMIT = 20e6 // bytes; X compresses anything heavier harder
const RATE = 9400 // kbit/s, with a second of slack: 17 s of it stay under the limit. At CRF 18 alone the ocean takes four times as much
const root = fileURLToPath(new URL('../', import.meta.url))
const out = `${root}trailer.mp4`, draft = `${root}trailer.part.mp4`

const server = await preview({ root: `${root}web`, logLevel: 'warn' })
const gpu = process.platform === 'darwin' ? ['--use-angle=metal'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--force-color-profile=srgb', ...gpu] })
let encoder
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } }), problems = []
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`) })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`))
  const healthy = () => { if (problems.length) throw new Error(`The page reported problems:\n${problems.join('\n')}`) }

  await page.goto(`${server.resolvedUrls.local[0]}?trailer=1`)
  // The page logs an error when it cannot start; do not sit out the timeout for that.
  await Promise.race([
    page.waitForFunction(() => window.__trailerReady === true, null, { timeout: 300_000 }),
    page.waitForEvent('console', { predicate: (m) => m.type() === 'error', timeout: 300_000 }).then(healthy),
  ])
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)
  })
  const fps = /swiftshader/i.test(renderer) ? 30 : 60, frames = SECONDS * fps
  console.log(`${renderer}\n${frames} frames at ${fps} fps`)

  encoder = spawn('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(fps), '-i', '-',
    // Players assume BT.709 for HD; without this the reds of the tuk-tuk and the mosque drift.
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709',
    '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '18', '-maxrate', `${RATE}k`, '-bufsize', `${RATE}k`, '-x264-params', 'aq-mode=3', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', draft,
  ], { stdio: ['pipe', 'inherit', 'inherit'] })
  const finished = Promise.race([once(encoder, 'close').then(([code]) => code), once(encoder, 'error').then(([e]) => { throw new Error(`ffmpeg did not start: ${e.message}`) })])
  finished.catch(() => {}) // reported below
  encoder.stdin.on('error', () => {}) // a dead encoder is reported by its exit code

  const cdp = await page.context().newCDPSession(page), began = Date.now()
  for (let frame = 0; frame < frames; frame++) {
    await page.evaluate(([frame, fps]) => window.__stepTrailer(frame, fps), [frame, fps])
    // Lossless like page.screenshot(), at a quarter of the time.
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
    if (!encoder.stdin.write(Buffer.from(data, 'base64'))) await Promise.race([once(encoder.stdin, 'drain'), finished])
    if (encoder.exitCode !== null) break
    if (frame % fps === fps - 1) console.log(`${(frame + 1) / fps} of ${SECONDS} s filmed, ${((Date.now() - began) / 1000).toFixed(0)} s taken`)
  }
  encoder.stdin.end()
  const code = await finished
  if (code) throw new Error(`ffmpeg failed with code ${code}`)
  healthy()
  const { size } = statSync(draft)
  if (size > LIMIT) throw new Error(`The video is ${(size / 1e6).toFixed(1)} MB, over the ${LIMIT / 1e6} MB limit`)
  renameSync(draft, out)
  console.log(`trailer.mp4: ${SECONDS} s, ${fps} fps, ${(size / 1e6).toFixed(1)} MB, no page errors`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  if (encoder?.exitCode === null) encoder.kill()
  rmSync(draft, { force: true })
  await browser.close()
  await server.close()
}
