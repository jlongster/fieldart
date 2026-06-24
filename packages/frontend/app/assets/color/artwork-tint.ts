import type { SampledColor } from './artwork-theme.ts'

export interface OklchColor {
  l: number
  c: number
  h: number
}

export interface ArtworkTint {
  temperature: number
}

export interface TemperatureBias {
  strength: number
  cool: Pick<OklchColor, 'c' | 'h'>
}

export function analyzeArtworkTint(colors: readonly SampledColor[]): ArtworkTint {
  let blueYellow = 0
  let total = 0
  for (let sample of colors) {
    let value = rgbToOklab(sample)
    blueYellow += value.b * sample.count
    total += sample.count
  }
  let average = total ? blueYellow / total : 0
  if (Math.abs(average) < 0.001) average = 0
  return {
    temperature: Math.max(-1, Math.min(1, average / 0.15)),
  }
}

export function biasOklchTemperature(color: OklchColor, temperature: number, bias: TemperatureBias): OklchColor {
  let amount = Math.min(1, Math.max(0, -temperature) * bias.strength)
  if (amount === 0) return { ...color }
  let target = bias.cool
  let sourceRadians = color.h * Math.PI / 180
  let targetRadians = target.h * Math.PI / 180
  let a = color.c * Math.cos(sourceRadians) * (1 - amount) + target.c * Math.cos(targetRadians) * amount
  let b = color.c * Math.sin(sourceRadians) * (1 - amount) + target.c * Math.sin(targetRadians) * amount
  return {
    l: color.l,
    c: Math.hypot(a, b),
    h: (Math.atan2(b, a) * 180 / Math.PI + 360) % 360,
  }
}

function rgbToOklab(color: Pick<SampledColor, 'r' | 'g' | 'b'>) {
  let linear = (channel: number) => {
    let value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  let r = linear(color.r)
  let g = linear(color.g)
  let b = linear(color.b)
  let l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  let m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  let s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  let labL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  let labA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  let labB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: labL, a: labA, b: labB }
}
