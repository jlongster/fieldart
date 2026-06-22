export interface SampledColor {
  r: number
  g: number
  b: number
  count: number
}

export interface ArtworkTheme {
  mode: 'light' | 'dark'
  variables: Record<string, string>
}

export function deriveArtworkTheme(colors: readonly SampledColor[]): ArtworkTheme {
  let samples = colors.length ? colors : [{ r: 250, g: 249, b: 246, count: 1 }]
  let total = samples.reduce((sum, sample) => sum + sample.count, 0)
  let luminance = samples.reduce((sum, sample) => sum + relativeLuminance(sample) * sample.count, 0) / total
  let mode: ArtworkTheme['mode'] = luminance < 0.10 ? 'dark' : 'light'
  let tint = themeMetrics(samples)
  let hue = tint.temperature >= 0 ? 75 : 250
  let temperatureStrength = 0.25 + Math.abs(tint.temperature) * 0.75
  let chroma = Math.min(0.018, tint.colorfulness * 0.14 * temperatureStrength)
  let color = (lightness: number, chromaScale = 1, alpha?: number) =>
    `oklch(${lightness}% ${(chroma * chromaScale).toFixed(4)} ${hue}${alpha === undefined ? '' : ` / ${alpha}`})`
  let gray = (lightness: number, alpha?: number) => color(lightness, 0.35, alpha)

  return mode === 'dark'
    ? { mode, variables: darkTheme(color, gray) }
    : { mode, variables: lightTheme(color, gray) }
}

function lightTheme(color: ColorFormatter, gray: ColorFormatter) {
  return {
    '--paper': color(98.5, 0.5), '--ink': gray(19), '--muted': gray(47), '--line': color(82, 0.45), '--panel': color(91, 0.7),
    '--surface-white': color(100, 0.25), '--surface-warm': color(98.7, 0.8), '--surface-control': color(96.5, 0.65),
    '--surface-popover': color(97.5, 0.7), '--surface-subtle': color(94.5, 0.55), '--surface-sidebar': color(96, 0.7),
    '--surface-workspace': color(89.5, 0.9), '--surface-disabled': color(88, 0.4), '--surface-prompt': color(98.7, 0.8, 0.9),
    '--surface-debug': color(97.5, 0.65, 0.96), '--text-subtle': gray(49), '--text-placeholder': gray(58), '--text-render': gray(43),
    '--text-on-dark': gray(98), '--border-control': color(77, 0.5), '--border-strong': color(71, 0.55), '--border-soft': color(80, 0.45),
    '--border-field': color(79, 0.45), '--border-disabled': color(80, 0.3), '--border-hover': color(49, 0.5),
    '--action-primary': color(25, 0.7), '--action-primary-border': color(28, 0.7), '--action-primary-hover': color(36, 0.65),
    '--status-dot': gray(58), '--shadow-color': gray(18, 0.16), '--shadow-color-soft': gray(18, 0.1),
    '--shadow-color-panel': gray(18, 0.14), '--shadow-color-popover': gray(18, 0.18), '--overlay-border': gray(18, 0.26),
    '--swatch-border': gray(18, 0.22), '--editor-surface': color(98.7, 0.8), '--editor-gutter-surface': color(96.5, 0.5),
    '--editor-text': gray(20), '--editor-gutter-text': gray(65), '--editor-gutter-border': color(86, 0.4),
    '--editor-selection': color(84, 1.5), '--editor-cursor': gray(32), '--editor-action-text': gray(44),
    '--artwork-border': color(76, 0.6),
    '--processing-border': color(88, 0.45, 0.55), '--processing-shimmer': color(100, 0.2, 0.95),
  }
}

function darkTheme(color: ColorFormatter, gray: ColorFormatter) {
  return {
    '--paper': color(29, 0.25), '--ink': gray(94), '--muted': gray(75), '--line': color(46, 0.28), '--panel': color(26, 0.35),
    '--surface-white': color(36, 0.22), '--surface-warm': color(31, 0.35), '--surface-control': color(35, 0.32),
    '--surface-popover': color(33, 0.35), '--surface-subtle': color(29.5, 0.3), '--surface-sidebar': color(28, 0.36),
    '--surface-workspace': color(23, 0.38), '--surface-disabled': color(39, 0.18), '--surface-prompt': color(33, 0.36, 0.92),
    '--surface-debug': color(30, 0.32, 0.96), '--text-subtle': gray(73), '--text-placeholder': gray(67), '--text-render': gray(79),
    '--text-on-dark': gray(18), '--border-control': color(47, 0.28), '--border-strong': color(55, 0.3), '--border-soft': color(42, 0.25),
    '--border-field': color(45, 0.25), '--border-disabled': color(40, 0.18), '--border-hover': color(71, 0.25),
    '--action-primary': color(90, 0.22), '--action-primary-border': color(84, 0.25), '--action-primary-hover': color(78, 0.25),
    '--status-dot': gray(65), '--shadow-color': gray(2, 0.38), '--shadow-color-soft': gray(2, 0.24),
    '--shadow-color-panel': gray(2, 0.32), '--shadow-color-popover': gray(2, 0.42), '--overlay-border': gray(95, 0.2),
    '--swatch-border': gray(95, 0.24), '--editor-surface': color(28.5, 0.35), '--editor-gutter-surface': color(25.5, 0.28),
    '--editor-text': gray(91), '--editor-gutter-text': gray(65), '--editor-gutter-border': color(40, 0.22),
    '--editor-selection': color(47, 0.7), '--editor-cursor': gray(85), '--editor-action-text': gray(76),
    '--artwork-border': color(35.5, 0, .5),
    '--processing-border': color(22, 0.5, 0.68), '--processing-shimmer': color(42, 0.6, 0.82),
  }
}

function themeMetrics(colors: readonly SampledColor[]) {
  let total = colors.reduce((sum, sample) => sum + sample.count, 0)
  let colorfulness = 0
  let temperature = 0
  let chromaticWeight = 0
  for (let sample of colors) {
    let value = rgbToOklch(sample)
    colorfulness += value.c * sample.count
    if (value.c > 0.005) {
      let radians = (value.h - 75) * Math.PI / 180
      let weight = value.c * sample.count
      temperature += Math.cos(radians) * weight
      chromaticWeight += weight
    }
  }
  return {
    colorfulness: total ? colorfulness / total : 0,
    temperature: chromaticWeight ? Math.max(-1, Math.min(1, temperature / chromaticWeight)) : 0,
  }
}

function relativeLuminance(color: Pick<SampledColor, 'r' | 'g' | 'b'>) {
  let linear = (channel: number) => { let value = channel / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b)
}

function rgbToOklch(color: Pick<SampledColor, 'r' | 'g' | 'b'>) {
  let linear = (channel: number) => { let value = channel / 255; return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4 }
  let r = linear(color.r), g = linear(color.g), b = linear(color.b)
  let l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  let m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  let s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  let labL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  let labA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  let labB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: labL, c: Math.hypot(labA, labB), h: (Math.atan2(labB, labA) * 180 / Math.PI + 360) % 360 }
}

type ColorFormatter = (lightness: number, chromaScale?: number, alpha?: number) => string
