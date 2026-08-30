/**
 * Downscale a captured artwork frame to a model-friendly JPEG data URL.
 * Screenshots travel through the conversation WebSocket and become image
 * tokens, so they are bounded in size.
 */
export async function encodeArtworkScreenshot(blob: Blob, maxSize = 768): Promise<{ image: string; width: number; height: number }> {
  let bitmap = await createImageBitmap(blob)
  try {
    let scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height))
    let width = Math.max(1, Math.round(bitmap.width * scale))
    let height = Math.max(1, Math.round(bitmap.height * scale))
    let canvas = new OffscreenCanvas(width, height)
    let context = canvas.getContext('2d')
    if (!context) throw new Error('Screenshot encoding is unavailable')
    context.drawImage(bitmap, 0, 0, width, height)
    let jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
    return { image: `data:image/jpeg;base64,${encodeBase64(await jpeg.arrayBuffer())}`, width, height }
  } finally {
    bitmap.close()
  }
}

function encodeBase64(buffer: ArrayBuffer): string {
  let bytes = new Uint8Array(buffer)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(binary)
}
