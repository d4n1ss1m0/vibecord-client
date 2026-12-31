// Group similar hues so white backgrounds and shadows don't wash out the avatar.
export function tileColor(pixels: Uint8ClampedArray) {
  const hues = Array.from({ length: 12 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }))
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i+1], b = pixels[i+2]
    const high = Math.max(r,g,b), chroma = high - Math.min(r,g,b)
    if (chroma < 18) continue
    const hue = high === r ? (g-b)/chroma : high === g ? 2+(b-r)/chroma : 4+(r-g)/chroma
    const bin = hues[(Math.round(hue*2)+12)%12]
    const weight = chroma * pixels[i+3]/255
    bin.weight += weight
    bin.r += r * weight
    bin.g += g * weight
    bin.b += b * weight
  }
  const best = hues.reduce((a,b) => a.weight >= b.weight ? a : b)
  if (best.weight <= pixels.length / 4) return '#32343b'
  const peak = Math.max(best.r,best.g,best.b)
  const rgb = [best.r,best.g,best.b].map(c => Math.round(25 + 46*c/peak))
  return 'rgb(' + rgb.join(' ') + ')'
}

export function sampleAvatar(image: HTMLImageElement) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  // Only sample the circular region visible in the call.
  ctx.arc(16,16,16,0,Math.PI*2)
  ctx.clip()
  ctx.drawImage(image,0,0,32,32)
  return tileColor(ctx.getImageData(0,0,32,32).data)
}
