const MAX_WIDTH = 1280
// iOS Safari refuses canvases above about 16.7 million pixels (spec §5).
const MAX_PIXELS = 16_000_000
const JPEG_QUALITY = 0.8

/**
 * The size to redraw an image at: at most 1280 px wide and 16,000,000 pixels in total, never upscaled.
 * Very tall screenshots are shrunk only as much as the pixel limit needs, so they stay readable.
 */
export function targetSize(width: number, height: number): { width: number; height: number } {
  let w = width
  let h = height
  if (w > MAX_WIDTH) {
    h = Math.floor((h * MAX_WIDTH) / w) // multiply first so the common cases give exact integers
    w = MAX_WIDTH
  }
  if (w * h > MAX_PIXELS) {
    const s = Math.sqrt(MAX_PIXELS / (w * h))
    w = Math.floor(w * s)
    h = Math.floor(h * s)
  }
  return { width: w, height: h }
}

/** Re-encodes a photo or image file as JPEG (quality 0.8) at targetSize. Needs a real browser. */
export async function compressImage(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file) // applies the photo's EXIF rotation
  } catch {
    throw new Error("Couldn't open this image.")
  }
  const canvas = document.createElement('canvas')
  try {
    const { width, height } = targetSize(bitmap.width, bitmap.height)
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error("Couldn't prepare this image.")
    ctx.fillStyle = '#ffffff' // transparent screenshots would otherwise turn black in a JPEG
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(bitmap, 0, 0, width, height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY))
    if (!blob) throw new Error("Couldn't prepare this image.")
    return blob
  } finally {
    bitmap.close()
    // iOS keeps canvas memory until the canvas is shrunk; release it straight away.
    canvas.width = 0
    canvas.height = 0
  }
}
