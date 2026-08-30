import { maxSrgbChroma } from './color.ts'
import type { OklchColor } from './color.ts'

export type OkhslColor = { h: number; s: number; l: number }
export type OkhsvColor = { h: number; s: number; v: number }

type ChromaScale = {
  readonly low: number
  readonly mid: number
  readonly max: number
}

const MID = 0.8
const MID_INVERSE = 1.25

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))

function toe(lightness: number) {
  const k1 = 0.206
  const k2 = 0.03
  const k3 = (1 + k1) / (1 + k2)
  const value = k3 * lightness - k1
  return 0.5 * (value + Math.sqrt(value * value + 4 * k2 * k3 * lightness))
}

function toeInverse(lightness: number) {
  const k1 = 0.206
  const k2 = 0.03
  const k3 = (1 + k1) / (1 + k2)
  return lightness * (lightness + k1) / (k3 * (lightness + k2))
}

function linearRgb(lightness: number, chroma: number, hue: number) {
  const radians = hue * Math.PI / 180
  const a = chroma * Math.cos(radians)
  const b = chroma * Math.sin(radians)
  const l = lightness + 0.3963377774 * a + 0.2158037573 * b
  const m = lightness - 0.1055613458 * a - 0.0638541728 * b
  const s = lightness - 0.0894841775 * a - 1.291485548 * b
  return {
    r: 4.0767416621 * l ** 3 - 3.3077115913 * m ** 3 + 0.2309699292 * s ** 3,
    g: -1.2684380046 * l ** 3 + 2.6097574011 * m ** 3 - 0.3413193965 * s ** 3,
    b: -0.0041960863 * l ** 3 - 0.7034186147 * m ** 3 + 1.707614701 * s ** 3,
  }
}

function maxSaturation(a: number, b: number) {
  let k0: number
  let k1: number
  let k2: number
  let k3: number
  let k4: number
  let red: number
  let green: number
  let blue: number
  if (-1.88170328 * a - 0.80936493 * b > 1) {
    [k0, k1, k2, k3, k4] = [1.19086277, 1.76576728, 0.59662641, 0.75515197, 0.56771245]
    ;[red, green, blue] = [4.0767416621, -3.3077115913, 0.2309699292]
  } else if (1.81444104 * a - 1.19445276 * b > 1) {
    [k0, k1, k2, k3, k4] = [0.73956515, -0.45954404, 0.08285427, 0.1254107, 0.14503204]
    ;[red, green, blue] = [-1.2684380046, 2.6097574011, -0.3413193965]
  } else {
    [k0, k1, k2, k3, k4] = [1.35733652, -0.00915799, -1.1513021, -0.50559606, 0.00692167]
    ;[red, green, blue] = [-0.0041960863, -0.7034186147, 1.707614701]
  }
  let saturation = k0 + k1 * a + k2 * b + k3 * a * a + k4 * a * b
  const kl = 0.3963377774 * a + 0.2158037573 * b
  const km = -0.1055613458 * a - 0.0638541728 * b
  const ks = -0.0894841775 * a - 1.291485548 * b
  const l = 1 + saturation * kl
  const m = 1 + saturation * km
  const s = 1 + saturation * ks
  const f = red * l ** 3 + green * m ** 3 + blue * s ** 3
  const first = red * 3 * kl * l ** 2 + green * 3 * km * m ** 2 + blue * 3 * ks * s ** 2
  const second = red * 6 * kl * kl * l + green * 6 * km * km * m + blue * 6 * ks * ks * s
  saturation -= f * first / (first * first - 0.5 * f * second)
  return saturation
}

function cusp(hue: number) {
  const radians = hue * Math.PI / 180
  const a = Math.cos(radians)
  const b = Math.sin(radians)
  const saturation = maxSaturation(a, b)
  const rgb = linearRgb(1, saturation, hue)
  const lightness = Math.cbrt(1 / Math.max(rgb.r, rgb.g, rgb.b))
  return { lightness, chroma: lightness * saturation }
}

export function maxSrgbChromaPoint(hue: number): OklchColor {
  const edge = cusp(hue)
  return { l: edge.lightness, c: edge.chroma * 0.9999, h: hue }
}

export function okhslChromaScale(lightness: number, hue: number): ChromaScale {
  if (lightness <= 0 || lightness >= 1) return { low: 0, mid: 0, max: 0 }
  const radians = hue * Math.PI / 180
  const a = Math.cos(radians)
  const b = Math.sin(radians)
  const edge = cusp(hue)
  const max = maxSrgbChroma(lightness, hue) * 0.9999
  const maximumS = edge.chroma / edge.lightness
  const maximumT = edge.chroma / (1 - edge.lightness)
  const triangle = Math.min(lightness * maximumS, (1 - lightness) * maximumT)
  const gamutScale = triangle > 0 ? max / triangle : 0
  const midS = 0.11516993 + 1 / (
    7.4477897 + 4.1590124 * b
    + a * (-2.19557347 + 1.75198401 * b + a * (-2.13704948 - 10.02301043 * b + a * (-4.24894561 + 5.38770819 * b + 4.69891013 * a)))
  )
  const midT = 0.11239642 + 1 / (
    1.6132032 - 0.68124379 * b
    + a * (0.40370612 + 0.90148123 * b + a * (-0.27087943 + 0.6122399 * b + a * (0.00299215 - 0.45399568 * b - 0.14661872 * a)))
  )
  const ca = lightness * midS
  const cb = (1 - lightness) * midT
  const mid = 0.9 * gamutScale * Math.sqrt(Math.sqrt(1 / (1 / ca ** 4 + 1 / cb ** 4)))
  const lowA = lightness * 0.4
  const lowB = (1 - lightness) * 0.8
  const low = Math.sqrt(1 / (1 / lowA ** 2 + 1 / lowB ** 2))
  return { low, mid: Math.min(mid, max), max }
}

export function okhslChroma(saturation: number, scale: ChromaScale) {
  const value = clamp01(saturation)
  if (scale.max <= 0 || scale.low <= 0 || scale.mid <= 0) return 0
  if (value < MID) {
    const t = MID_INVERSE * value
    const k1 = MID * scale.low
    const k2 = 1 - k1 / scale.mid
    return t * k1 / (1 - k2 * t)
  }
  if (scale.max <= scale.mid) return scale.max
  const t = (value - MID) / (1 - MID)
  const k0 = scale.mid
  const k1 = (1 - MID) * scale.mid ** 2 * MID_INVERSE ** 2 / scale.low
  const k2 = 1 - k1 / (scale.max - scale.mid)
  return Math.min(scale.max, k0 + t * k1 / (1 - k2 * t))
}

export function okhslSaturation(chroma: number, scale: ChromaScale) {
  if (chroma <= 0 || scale.max <= 0 || scale.low <= 0 || scale.mid <= 0) return 0
  if (chroma < scale.mid) {
    const k1 = MID * scale.low
    const k2 = 1 - k1 / scale.mid
    return clamp01(MID * chroma / (k1 + k2 * chroma))
  }
  if (scale.max <= scale.mid) return 1
  const k0 = scale.mid
  const k1 = (1 - MID) * scale.mid ** 2 * MID_INVERSE ** 2 / scale.low
  const k2 = 1 - k1 / (scale.max - scale.mid)
  return clamp01(MID + (1 - MID) * (chroma - k0) / (k1 + k2 * (chroma - k0)))
}

export function okhslToOklch(value: OkhslColor): OklchColor {
  const lightness = toeInverse(clamp01(value.l))
  const scale = okhslChromaScale(lightness, value.h)
  return { l: lightness, c: okhslChroma(value.s, scale), h: value.h }
}

export function oklchToOkhsl(value: OklchColor): OkhslColor {
  const scale = okhslChromaScale(value.l, value.h)
  return { l: toe(clamp01(value.l)), s: okhslSaturation(value.c, scale), h: value.h }
}

export function okhsvToOklch(value: OkhsvColor): OklchColor {
  const hue = Number.isFinite(value.h) ? value.h : 0
  const edge = cusp(hue)
  const maximumS = edge.chroma / edge.lightness
  const maximumT = edge.chroma / (1 - edge.lightness)
  const saturation = clamp01(value.s)
  const brightness = clamp01(value.v)
  const baseSaturation = 0.5
  const k = 1 - baseSaturation / maximumS
  const denominator = baseSaturation + maximumT - maximumT * k * saturation
  const valueLightness = 1 - saturation * baseSaturation / denominator
  const valueChroma = saturation * maximumT * baseSaturation / denominator
  let lightness = brightness * valueLightness
  let chroma = brightness * valueChroma
  const toedValueLightness = toeInverse(valueLightness)
  const toedValueChroma = valueLightness > 0 ? valueChroma * toedValueLightness / valueLightness : 0
  const nextLightness = toeInverse(lightness)
  chroma = lightness > 0 ? chroma * nextLightness / lightness : 0
  lightness = nextLightness
  const rgb = linearRgb(toedValueLightness, toedValueChroma, hue)
  const scale = Math.cbrt(1 / Math.max(rgb.r, rgb.g, rgb.b, 1e-9))
  return { l: lightness * scale, c: chroma * scale, h: hue }
}

export function oklchToOkhsv(value: OklchColor): OkhsvColor {
  const hue = Number.isFinite(value.h) ? value.h : 0
  if (value.l <= 0) return { h: hue, s: 0, v: 0 }
  const edge = cusp(hue)
  const maximumS = edge.chroma / edge.lightness
  const maximumT = edge.chroma / (1 - edge.lightness)
  const baseSaturation = 0.5
  const k = 1 - baseSaturation / maximumS
  const t = maximumT / (value.c + value.l * maximumT)
  const valueLightness = t * value.l
  const valueChroma = t * value.c
  const toedValueLightness = toeInverse(valueLightness)
  const toedValueChroma = valueLightness > 0 ? valueChroma * toedValueLightness / valueLightness : 0
  const rgb = linearRgb(toedValueLightness, toedValueChroma, hue)
  const scale = Math.cbrt(1 / Math.max(rgb.r, rgb.g, rgb.b, 1e-9))
  let lightness = value.l / scale
  const nextLightness = toe(lightness)
  lightness = nextLightness
  const saturation = (baseSaturation + maximumT) * valueChroma / (maximumT * baseSaturation + maximumT * k * valueChroma)
  const brightness = valueLightness > 0 ? lightness / valueLightness : 0
  return { h: hue, s: clamp01(saturation), v: clamp01(brightness) }
}
