import { analyzeArtworkTint, biasOklchTemperature, effectiveTintAmount, type OklchColor, type TemperatureBias } from './artwork-tint.ts'

export interface SampledColor {
  r: number
  g: number
  b: number
  count: number
}

export interface ArtworkTheme {
  mode: "light" | "dark"
  temperature: number
  chroma: number
  chromaFactor: number
  tintAmount: number
  baseVariables: Record<string, string>
  variables: Record<string, string>
}

export interface ThemeConfiguration {
  light: TemperatureBias
  dark: TemperatureBias
}

export type ThemeColorOverrides = Record<ArtworkTheme['mode'], Record<string, OklchColor>>

export interface SemanticColorMapping {
  primitive: string
  alpha?: number
}

export const semanticColorMappings: Record<ArtworkTheme['mode'], Record<string, SemanticColorMapping>> = {
  light: {
    '--surface-background': { primitive: '--gray-10' },
    '--surface-offset': { primitive: '--gray-20' },
    '--surface-input': { primitive: '--gray-0' },
    '--surface-canvas': { primitive: '--gray-30' },
    '--text-primary': { primitive: '--gray-100' },
    '--text-secondary': { primitive: '--gray-70' },
    '--border-subtle': { primitive: '--gray-30' },
    '--border-default': { primitive: '--gray-40' },
    '--border-strong': { primitive: '--gray-50' },
    '--border-focus': { primitive: '--gray-70' },
    '--action-primary': { primitive: '--gray-90' },
    '--action-primary-hover': { primitive: '--gray-80' },
    '--action-primary-foreground': { primitive: '--gray-0' },
    '--status-danger': { primitive: '--red-70' },
    '--status-warning': { primitive: '--amber-70' },
    '--shadow-default': { primitive: '--gray-100', alpha: 0.18 },
  },
  dark: {
    '--surface-background': { primitive: '--gray-90' },
    '--surface-offset': { primitive: '--gray-80' },
    '--surface-input': { primitive: '--gray-70' },
    '--surface-canvas': { primitive: '--gray-100' },
    '--text-primary': { primitive: '--gray-0' },
    '--text-secondary': { primitive: '--gray-30' },
    '--border-subtle': { primitive: '--gray-80' },
    '--border-default': { primitive: '--gray-70' },
    '--border-strong': { primitive: '--gray-60' },
    '--border-focus': { primitive: '--gray-30' },
    '--action-primary': { primitive: '--gray-10' },
    '--action-primary-hover': { primitive: '--gray-20' },
    '--action-primary-foreground': { primitive: '--gray-100' },
    '--status-danger': { primitive: '--red-30' },
    '--status-warning': { primitive: '--amber-30' },
    '--shadow-default': { primitive: '--gray-100', alpha: 0.42 },
  },
}

export const defaultThemeConfiguration: ThemeConfiguration = {
  light: { strength: 1, cool: { c: 0.018, h: 250 } },
  dark: { strength: 0.22, cool: { c: 0.014, h: 235 } },
}

export const emptyThemeColorOverrides: ThemeColorOverrides = { light: {}, dark: {} }

export function baseThemeVariables(mode: ArtworkTheme['mode'], overrides: ThemeColorOverrides = emptyThemeColorOverrides) {
  let palette = mode === 'dark' ? darkPalette() : lightPalette()
  return serializePalette(Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, { ...color, ...overrides[mode][name] }])))
}

export function semanticThemeVariables(mode: ArtworkTheme['mode']) {
  return Object.fromEntries(Object.entries(semanticColorMappings[mode]).map(([name, mapping]) => [
    name,
    mapping.alpha === undefined ? `var(${mapping.primitive})` : `color-mix(in oklch, var(${mapping.primitive}) ${mapping.alpha * 100}%, transparent)`,
  ]))
}

export function deriveArtworkTheme(
  colors: readonly SampledColor[],
  configuration: ThemeConfiguration = defaultThemeConfiguration,
  overrides: ThemeColorOverrides = emptyThemeColorOverrides,
): ArtworkTheme {
  let samples = colors.length ? colors : [{ r: 250, g: 249, b: 246, count: 1 }]
  let total = samples.reduce((sum, sample) => sum + sample.count, 0)
  let luminance = samples.reduce((sum, sample) => sum + relativeLuminance(sample) * sample.count, 0) / total
  let mode: ArtworkTheme["mode"] = luminance < 0.1 ? "dark" : "light"
  let tint = analyzeArtworkTint(samples)
  let palette = mode === "dark" ? darkPalette() : lightPalette()
  let base = Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, { ...color, ...overrides[mode][name] }]))
  return {
    mode,
    temperature: tint.temperature,
    chroma: tint.chroma,
    chromaFactor: tint.chromaFactor,
    tintAmount: effectiveTintAmount(tint, configuration[mode]),
    baseVariables: serializePalette(base),
    variables: { ...serializePalette(applyTemperature(base, tint, configuration[mode])), ...semanticThemeVariables(mode) },
  }
}

function lightPalette(): Record<string, OklchColor> {
  return {
    "--gray-0": { l: 100, c: 0.0020, h: 75 },
    "--gray-10": { l: 98.7, c: 0.0040, h: 75 },
    "--gray-20": { l: 96, c: 0.0060, h: 75 },
    "--gray-30": { l: 91, c: 0.0080, h: 75 },
    "--gray-40": { l: 82, c: 0.0090, h: 75 },
    "--gray-50": { l: 71, c: 0.0090, h: 75 },
    "--gray-60": { l: 58, c: 0.0080, h: 75 },
    "--gray-70": { l: 47, c: 0.0070, h: 75 },
    "--gray-80": { l: 36, c: 0.0060, h: 75 },
    "--gray-90": { l: 25, c: 0.0040, h: 75 },
    "--gray-100": { l: 19, c: 0.0020, h: 75 },
    "--red-0": { l: 100, c: 0.1000, h: 28 },
    "--red-10": { l: 98.7, c: 0.1000, h: 28 },
    "--red-20": { l: 96, c: 0.1000, h: 28 },
    "--red-30": { l: 91, c: 0.1000, h: 28 },
    "--red-40": { l: 82, c: 0.1000, h: 28 },
    "--red-50": { l: 71, c: 0.1000, h: 28 },
    "--red-60": { l: 58, c: 0.1000, h: 28 },
    "--red-70": { l: 47, c: 0.1000, h: 28 },
    "--red-80": { l: 36, c: 0.1000, h: 28 },
    "--red-90": { l: 25, c: 0.1000, h: 28 },
    "--red-100": { l: 19, c: 0.1000, h: 28 },
    "--amber-0": { l: 100, c: 0.0900, h: 65 },
    "--amber-10": { l: 98.7, c: 0.0900, h: 65 },
    "--amber-20": { l: 96, c: 0.0900, h: 65 },
    "--amber-30": { l: 91, c: 0.0900, h: 65 },
    "--amber-40": { l: 82, c: 0.0900, h: 65 },
    "--amber-50": { l: 71, c: 0.0900, h: 65 },
    "--amber-60": { l: 58, c: 0.0900, h: 65 },
    "--amber-70": { l: 47, c: 0.0900, h: 65 },
    "--amber-80": { l: 36, c: 0.0900, h: 65 },
    "--amber-90": { l: 25, c: 0.0900, h: 65 },
    "--amber-100": { l: 19, c: 0.0900, h: 65 },
  }
}

function darkPalette(): Record<string, OklchColor> {
  return {
    "--gray-0": { l: 96, c: 0.0020, h: 235 },
    "--gray-10": { l: 91, c: 0.0035, h: 235 },
    "--gray-20": { l: 84, c: 0.0050, h: 235 },
    "--gray-30": { l: 76, c: 0.0060, h: 235 },
    "--gray-40": { l: 66, c: 0.0070, h: 235 },
    "--gray-50": { l: 55, c: 0.0070, h: 235 },
    "--gray-60": { l: 46, c: 0.0065, h: 235 },
    "--gray-70": { l: 39, c: 0.0060, h: 235 },
    "--gray-80": { l: 33, c: 0.0050, h: 235 },
    "--gray-90": { l: 28, c: 0.0040, h: 235 },
    "--gray-100": { l: 23, c: 0.0030, h: 235 },
    "--red-0": { l: 96, c: 0.0850, h: 24 },
    "--red-10": { l: 91, c: 0.0850, h: 24 },
    "--red-20": { l: 84, c: 0.0850, h: 24 },
    "--red-30": { l: 76, c: 0.0850, h: 24 },
    "--red-40": { l: 66, c: 0.0850, h: 24 },
    "--red-50": { l: 55, c: 0.0850, h: 24 },
    "--red-60": { l: 46, c: 0.0850, h: 24 },
    "--red-70": { l: 39, c: 0.0850, h: 24 },
    "--red-80": { l: 33, c: 0.0850, h: 24 },
    "--red-90": { l: 28, c: 0.0850, h: 24 },
    "--red-100": { l: 23, c: 0.0850, h: 24 },
    "--amber-0": { l: 96, c: 0.0750, h: 72 },
    "--amber-10": { l: 91, c: 0.0750, h: 72 },
    "--amber-20": { l: 84, c: 0.0750, h: 72 },
    "--amber-30": { l: 76, c: 0.0750, h: 72 },
    "--amber-40": { l: 66, c: 0.0750, h: 72 },
    "--amber-50": { l: 55, c: 0.0750, h: 72 },
    "--amber-60": { l: 46, c: 0.0750, h: 72 },
    "--amber-70": { l: 39, c: 0.0750, h: 72 },
    "--amber-80": { l: 33, c: 0.0750, h: 72 },
    "--amber-90": { l: 28, c: 0.0750, h: 72 },
    "--amber-100": { l: 23, c: 0.0750, h: 72 },
  }
}

function applyTemperature(palette: Record<string, OklchColor>, tint: ReturnType<typeof analyzeArtworkTint>, bias: TemperatureBias) {
  return Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, biasOklchTemperature(color, tint, bias)]))
}

function serializePalette(palette: Record<string, OklchColor>): Record<string, string> {
  return Object.fromEntries(Object.entries(palette).map(([name, color]) => [name, `oklch(${color.l}% ${color.c.toFixed(4)} ${color.h.toFixed(2)})`]))
}

function relativeLuminance(color: Pick<SampledColor, "r" | "g" | "b">) {
  let linear = (channel: number) => {
    let value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b)
}
