export type OklchColor = { l: number; c: number; h: number }

export class RGBA {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number

  private constructor(r: number, g: number, b: number, a: number) {
    this.r = r
    this.g = g
    this.b = b
    this.a = a
  }

  static fromInts(r: number, g: number, b: number, a = 255) {
    return new RGBA(r / 255, g / 255, b / 255, a / 255)
  }

  static clone(color: RGBA) {
    return new RGBA(color.r, color.g, color.b, color.a)
  }

  static fromHex(value: string) {
    const hex = value.slice(1)
    const expanded = hex.length === 3 || hex.length === 4 ? [...hex].map((part) => part + part).join('') : hex
    if (expanded.length !== 6 && expanded.length !== 8) throw new Error(`Invalid hex color: ${value}`)
    return RGBA.fromInts(
      Number.parseInt(expanded.slice(0, 2), 16),
      Number.parseInt(expanded.slice(2, 4), 16),
      Number.parseInt(expanded.slice(4, 6), 16),
      expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) : 255,
    )
  }

  toInts() {
    return [this.r, this.g, this.b, this.a].map((value) => Math.round(value * 255)) as [number, number, number, number]
  }

  equals(color: RGBA) {
    return this.r === color.r && this.g === color.g && this.b === color.b && this.a === color.a
  }
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value))
}

function linearToSrgb(value: number) {
  if (value <= 0.0031308) return value * 12.92
  return 1.055 * Math.pow(value, 1 / 2.4) - 0.055
}

function srgbToLinear(value: number) {
  if (value <= 0.04045) return value / 12.92
  return Math.pow((value + 0.055) / 1.055, 2.4)
}

export function rgbToOklch(r: number, g: number, b: number): OklchColor {
  const red = srgbToLinear(r)
  const green = srgbToLinear(g)
  const blue = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bValue = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const hue = Math.atan2(bValue, a) * (180 / Math.PI)
  return { l: lightness, c: Math.sqrt(a * a + bValue * bValue), h: hue < 0 ? hue + 360 : hue }
}

function oklchToRgb(value: OklchColor) {
  const a = value.c * Math.cos((value.h * Math.PI) / 180)
  const b = value.c * Math.sin((value.h * Math.PI) / 180)
  const l = value.l + 0.3963377774 * a + 0.2158037573 * b
  const m = value.l - 0.1055613458 * a - 0.0638541728 * b
  const s = value.l - 0.0894841775 * a - 1.291485548 * b
  return {
    r: linearToSrgb(4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3),
    g: linearToSrgb(-1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 - 0.3413193965 * s ** 3),
    b: linearToSrgb(-0.0041960863 * l ** 3 - 0.7034186147 * m ** 3 + 1.707614701 * s ** 3),
  }
}

export function isOklchInSrgbGamut(value: OklchColor) {
  if (value.l < 0 || value.l > 1 || value.c < 0) return false
  const color = oklchToRgb(value)
  const epsilon = 0.000001
  return Object.values(color).every((part) => part >= -epsilon && part <= 1 + epsilon)
}

export function maxSrgbChroma(lightness: number, hue: number) {
  if (lightness <= 0 || lightness >= 1) return 0
  let lower = 0
  let upper = 0.5
  for (let index = 0; index < 22; index += 1) {
    const chroma = (lower + upper) / 2
    if (isOklchInSrgbGamut({ l: lightness, c: chroma, h: hue })) lower = chroma
    else upper = chroma
  }
  return lower
}

export function rotateOklchHueInSrgb(value: OklchColor, hue: number): OklchColor {
  return {
    l: value.l,
    c: Math.min(value.c, maxSrgbChroma(value.l, hue) * 0.9999),
    h: hue,
  }
}

function fitOklch(value: OklchColor) {
  const base = { l: clamp(value.l, 0, 1), c: Math.max(0, value.c), h: ((value.h % 360) + 360) % 360 }
  const inGamut = (color: ReturnType<typeof oklchToRgb>) =>
    color.r >= 0 && color.r <= 1 && color.g >= 0 && color.g <= 1 && color.b >= 0 && color.b <= 1
  if (inGamut(oklchToRgb(base))) return base
  const candidates = Array.from({ length: 24 }, (_, index) => ({ ...base, c: base.c * 0.9 ** (index + 1) }))
  return candidates.find((candidate) => inGamut(oklchToRgb(candidate))) ?? { ...base, c: 0 }
}

export function oklchToHex(value: OklchColor) {
  const color = oklchToRgb(fitOklch(value))
  const byte = (part: number) => Math.round(clamp(part, 0, 1) * 255).toString(16).padStart(2, '0')
  return `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`
}
