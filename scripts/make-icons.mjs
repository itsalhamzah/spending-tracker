// Renders the app icons (amber receipt on a dark background) into public/icons, and the pictures an iPhone shows while
// the app is opening into public/launch.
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

async function publicDir(name) {
  const dir = fileURLToPath(new URL(`../public/${name}/`, import.meta.url))
  await mkdir(dir, { recursive: true })
  return dir
}
const outDir = await publicDir('icons')

const sizes = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon-180.png', 180],
]
for (const [name, size] of sizes) {
  await sharp(Buffer.from(svg)).resize(size, size).png().toFile(outDir + name)
  console.log(`wrote public/icons/${name}`)
}

// Launch pictures: the empty page and its tab bar, so the app appears to be there from the first moment. An iPhone uses
// one only when it is exactly as big as its screen, so each size needs its own file and its own line in index.html.
// [width, height, pixels per point, height of the home indicator], in points, upright. The Pro and Pro Max kept their
// sizes in 2025 and 2026. The minis report 375 x 812 to a web page. The folding iPhone Duo is left out: its sizes as
// seen by a web page aren't confirmed, and a phone without a picture simply starts plain.
const screens = [
  [440, 956, 3, 34], // 18, 17 and 16 Pro Max
  [402, 874, 3, 34], // 18, 17 and 16 Pro, 17
  [420, 912, 3, 34], // Air
  [430, 932, 3, 34], // 16 Plus, 15 Pro Max, 15 Plus, 14 Pro Max
  [393, 852, 3, 34], // 16, 15 Pro, 15, 14 Pro
  [390, 844, 3, 34], // 17e, 16e, 14, 13 Pro, 13, 12 Pro, 12
  [428, 926, 3, 34], // 14 Plus, 13 Pro Max, 12 Pro Max
  [375, 812, 3, 34], // 13 mini, 12 mini, 11 Pro, XS, X
  [414, 896, 3, 34], // 11 Pro Max, XS Max
  [414, 896, 2, 34], // 11, XR
  [375, 667, 2, 0], // SE (2nd and 3rd)
]
const TAB_BAR = 57 // its height in src/index.css, above the home indicator
const launchDir = await publicDir('launch')
for (const [w, h, scale, home] of screens) {
  const [width, height, top] = [w * scale, h * scale, (h - home - TAB_BAR) * scale]
  const page = `
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <rect width="100%" height="100%" fill="${BG}"/>
  <rect y="${top}" width="100%" height="100%" fill="#151516"/>
  <rect y="${top}" width="100%" height="${scale}" fill="#26262a"/>
</svg>`
  await sharp(Buffer.from(page)).png({ palette: true, compressionLevel: 9 }).toFile(`${launchDir}${width}x${height}.png`)
  console.log(`wrote public/launch/${width}x${height}.png`)
}
