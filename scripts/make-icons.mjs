// Renders the app icons (amber receipt on a dark background) into public/icons.
// Run with: npm run icons
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const BG = '#0b0b0c'
const AMBER = '#f59e0b'

// 512 × 512 artwork. The glyph stays inside the central 80% so it survives
// maskable cropping on Android and the rounded corners on iOS.
const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="${BG}"/>
  <path d="M156 112 V400 L181 384 L206 400 L231 384 L256 400 L281 384 L306 400 L331 384 L356 400 V112
           L331 128 L306 112 L281 128 L256 112 L231 128 L206 112 L181 128 Z"
        fill="none" stroke="${AMBER}" stroke-width="22" stroke-linejoin="round"/>
  <path d="M196 196 H316 M196 252 H316 M196 308 H272"
        stroke="${AMBER}" stroke-width="22" stroke-linecap="round"/>
</svg>`

const outDir = fileURLToPath(new URL('../public/icons/', import.meta.url))
await mkdir(outDir, { recursive: true })

const sizes = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon-180.png', 180],
]
for (const [name, size] of sizes) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(outDir + name)
  console.log(`wrote public/icons/${name}`)
}
