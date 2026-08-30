import { clamp, lerp } from './math.ts'
import type { ColorValue, Oklab, Oklch, Rgba } from './types.ts'

export function oklab(l: number, a: number, b: number, alpha = 1): Oklab {
  return { space: 'oklab', l, a, b, alpha }
}

export function oklch(l: number, c: number, h: number, alpha = 1): Oklch {
  return { space: 'oklch', l, c, h, alpha }
}

export function color(value: ColorValue): Rgba {
  if (typeof value === 'string') value = parseColor(value)
  if ('r' in value) return validateRgba(value)
  return gamutMapOklab(value.space === 'oklch' ? oklchToOklab(value) : value)
}

export function parseColor(value: string): Rgba | Oklab | Oklch {
  let input = value.trim()
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(input)) {
    return {
      r: parseInt(input.slice(1, 3), 16) / 255,
      g: parseInt(input.slice(3, 5), 16) / 255,
      b: parseInt(input.slice(5, 7), 16) / 255,
      a: input.length === 9 ? parseInt(input.slice(7, 9), 16) / 255 : 1,
    }
  }
  let match = input.match(/^(oklab|oklch)\(\s*([+-]?[\d.]+)%?\s+([+-]?[\d.]+)\s+([+-]?[\d.]+)(?:deg)?(?:\s*\/\s*([+-]?[\d.]+)%?)?\s*\)$/i)
  if (!match) throw new TypeError(`Invalid color: ${value}`)
  let lightness = Number(match[2])
  let opacity = match[5] === undefined ? 1 : Number(match[5])
  let l = lightness <= 1 ? lightness : lightness / 100
  let alpha = opacity <= 1 ? opacity : opacity / 100
  if (![l, alpha, Number(match[3]), Number(match[4])].every(Number.isFinite)) throw new TypeError(`Invalid color: ${value}`)
  return match[1].toLowerCase() === 'oklab'
    ? oklab(l, Number(match[3]), Number(match[4]), alpha)
    : oklch(l, Number(match[3]), Number(match[4]), alpha)
}

export function isColor(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try { parseColor(value); return true } catch { return false }
}

export function isInSrgbGamut(value: ColorValue): boolean {
  let resolved = typeof value === 'string' ? parseColor(value) : value
  if ('r' in resolved) return inGamut(resolved)
  return inGamut(oklabToSrgb(resolved.space === 'oklch' ? oklchToOklab(resolved) : resolved))
}

export function toOklab(value: ColorValue): Oklab {
  if (typeof value !== 'string' && 'space' in value) return value.space === 'oklab' ? { ...value } : oklchToOklab(value)
  let rgb = color(value)
  let r = srgbToLinear(rgb.r), g = srgbToLinear(rgb.g), b = srgbToLinear(rgb.b)
  let l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  let m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  let s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return oklab(
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    rgb.a,
  )
}

export function toOklch(value: ColorValue): Oklch {
  let lab = toOklab(value)
  return oklch(lab.l, Math.hypot(lab.a, lab.b), normalizeHue(Math.atan2(lab.b, lab.a) * 180 / Math.PI), lab.alpha)
}

export function withAlpha(value: ColorValue, alpha: number): Rgba {
  let resolved = color(value)
  return { ...resolved, a: resolved.a * clamp(alpha) }
}

export function mixColor(first: ColorValue, second: ColorValue, amount: number): Rgba {
  let a = toOklab(first), b = toOklab(second), t = clamp(amount)
  return color(oklab(lerp(a.l, b.l, t), lerp(a.a, b.a, t), lerp(a.b, b.b, t), lerp(a.alpha ?? 1, b.alpha ?? 1, t)))
}

export function mixOklch(first: ColorValue, second: ColorValue, amount: number): Rgba {
  let a = toOklch(first), b = toOklch(second), t = clamp(amount)
  let delta = ((b.h - a.h + 540) % 360) - 180
  return color(oklch(lerp(a.l, b.l, t), lerp(a.c, b.c, t), a.h + delta * t, lerp(a.alpha ?? 1, b.alpha ?? 1, t)))
}

/**
 * Continuous multi-stop color ramp interpolated in OKLCH. `ramp(stops)(t)`
 * returns the color at normalized position t in [0, 1].
 */
export function ramp(stops: ColorValue[]): (amount: number) => Rgba {
  if (stops.length === 0) throw new Error('ramp requires at least one color stop')
  if (stops.length === 1) {
    let only = color(stops[0])
    return () => only
  }
  return (amount) => {
    let position = Math.min(1, Math.max(0, amount)) * (stops.length - 1)
    let index = Math.min(stops.length - 2, Math.floor(position))
    return mixOklch(stops[index], stops[index + 1], position - index)
  }
}

/**
 * Weighted color chooser: `weightedPalette([[ink, 3], [accent, 1]])(random.float())`
 * picks ink three times as often as accent.
 */
export function weightedPalette(entries: Array<[ColorValue, number]>): (amount: number) => Rgba {
  if (entries.length === 0) throw new Error('weightedPalette requires at least one entry')
  let total = entries.reduce((sum, [, weight]) => sum + Math.max(0, weight), 0)
  let resolved = entries.map(([value, weight]) => ({ color: color(value), weight: Math.max(0, weight) }))
  return (amount) => {
    let target = Math.min(1, Math.max(0, amount)) * total
    let accumulated = 0
    for (let entry of resolved) {
      accumulated += entry.weight
      if (target <= accumulated) return entry.color
    }
    return resolved[resolved.length - 1].color
  }
}

export function palette(values: ColorValue[]): Rgba[] {
  if (values.length === 0) throw new RangeError('A palette requires at least one color')
  return values.map(color)
}

export function samplePalette(values: readonly Rgba[], amount: number): Rgba {
  if (values.length === 1) return { ...values[0] }
  let scaled = clamp(amount) * (values.length - 1)
  let index = Math.min(values.length - 2, Math.floor(scaled))
  return mixColor(values[index], values[index + 1], scaled - index)
}

function oklchToOklab(value: Oklch): Oklab {
  let angle = value.h * Math.PI / 180
  return oklab(value.l, value.c * Math.cos(angle), value.c * Math.sin(angle), value.alpha)
}

function gamutMapOklab(value: Oklab): Rgba {
  let direct = oklabToSrgb(value)
  if (inGamut(direct)) return clampRgba(direct)
  let chroma = Math.hypot(value.a, value.b)
  if (chroma === 0) return clampRgba(direct)
  let low = 0, high = 1, best = oklabToSrgb(oklab(value.l, 0, 0, value.alpha))
  for (let iteration = 0; iteration < 16; iteration++) {
    let scale = (low + high) / 2
    let candidate = oklabToSrgb(oklab(value.l, value.a * scale, value.b * scale, value.alpha))
    if (inGamut(candidate)) { low = scale; best = candidate } else high = scale
  }
  return clampRgba(best)
}

function oklabToSrgb(value: Oklab): Rgba {
  let l = value.l + 0.3963377774 * value.a + 0.2158037573 * value.b
  let m = value.l - 0.1055613458 * value.a - 0.0638541728 * value.b
  let s = value.l - 0.0894841775 * value.a - 1.291485548 * value.b
  l *= l * l; m *= m * m; s *= s * s
  return {
    r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    a: value.alpha ?? 1,
  }
}

function srgbToLinear(value: number) { return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }
function linearToSrgb(value: number) { return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055 }
function inGamut(value: Rgba) { return value.r >= 0 && value.r <= 1 && value.g >= 0 && value.g <= 1 && value.b >= 0 && value.b <= 1 }
function clampRgba(value: Rgba): Rgba { return { r: clamp(value.r), g: clamp(value.g), b: clamp(value.b), a: clamp(value.a) } }
function validateRgba(value: Rgba): Rgba {
  if (![value.r, value.g, value.b, value.a].every(Number.isFinite)) throw new TypeError('RGB channels must be finite')
  return clampRgba(value)
}
function normalizeHue(value: number) { return ((value % 360) + 360) % 360 }
