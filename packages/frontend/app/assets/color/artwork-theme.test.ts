import { describe, expect, test } from 'bun:test'

import { defaultThemeConfiguration, deriveArtworkTheme, emptyThemeColorOverrides, semanticColorMappings, semanticThemeVariables } from './artwork-theme.ts'
import { analyzeArtworkTint, biasOklchTemperature, effectiveTintAmount, tintStrengthMultiplier } from './artwork-tint.ts'

describe('artwork theme', () => {
  test('cools the static light palette but leaves warm artwork unchanged', () => {
    let blue = deriveArtworkTheme([{ r: 70, g: 120, b: 240, count: 48 }])
    let rose = deriveArtworkTheme([{ r: 244, g: 176, b: 72, count: 48 }])

    expect(blue.mode).toBe('light')
    expect(rose.mode).toBe('light')
    expect(lightness(blue.variables['--gray-20'])).toBe(96)
    expect(lightness(rose.variables['--gray-20'])).toBe(96)
    expect(blue.variables).not.toEqual(rose.variables)
    expect(blue.baseVariables).toEqual(rose.baseVariables)
    expect(hue(blue.baseVariables['--gray-20'])).toBe(75)
    expect(hue(blue.variables['--gray-20'])).toBeGreaterThan(180)
    expect(hue(rose.variables['--gray-20'])).toBe(75)
    for (let [name, value] of Object.entries(rose.baseVariables)) expect(rose.variables[name]).toBe(value)
  })

  test('analyzes blue-yellow temperature in Oklab', () => {
    let warm = analyzeArtworkTint([{ r: 244, g: 176, b: 72, count: 48 }])
    let cool = analyzeArtworkTint([{ r: 70, g: 120, b: 240, count: 48 }])
    let neutral = analyzeArtworkTint([{ r: 220, g: 220, b: 220, count: 48 }])
    expect(warm.temperature).toBeGreaterThan(0)
    expect(cool.temperature).toBeLessThan(0)
    expect(neutral.temperature).toBe(0)
    expect(cool.chroma).toBeGreaterThan(neutral.chroma)
    expect(cool.chromaFactor).toBeGreaterThan(neutral.chromaFactor)
  })

  test('increases cool tint strength with count-weighted artwork chroma', () => {
    let lowChroma = { blueYellow: -0.075, temperature: -0.5, chroma: 0, chromaFactor: 0 }
    let highChroma = { ...lowChroma, chroma: 0.15, chromaFactor: 1 }
    let bias = { strength: 0.5, cool: { c: 0.03, h: 250 } }

    expect(tintStrengthMultiplier(lowChroma)).toBe(1)
    expect(tintStrengthMultiplier(highChroma)).toBe(2)
    expect(effectiveTintAmount(lowChroma, bias)).toBe(0.25)
    expect(effectiveTintAmount(highChroma, bias)).toBe(0.5)
    expect(effectiveTintAmount({ ...highChroma, temperature: 0.5 }, bias)).toBe(0)

    let weighted = analyzeArtworkTint([
      { r: 220, g: 220, b: 220, count: 47 },
      { r: 70, g: 120, b: 240, count: 1 },
    ])
    expect(weighted.chroma).toBeLessThan(highChroma.chroma)
  })

  test('preserves lightness while mixing toward the configurable cool anchor', () => {
    let bias = { strength: 0.5, cool: { c: 0.03, h: 250 } }
    let neutral = { l: 82, c: 0, h: 0 }
    let warm = biasOklchTemperature(neutral, { blueYellow: 0.15, temperature: 1, chroma: 0, chromaFactor: 0 }, bias)
    let cool = biasOklchTemperature(neutral, { blueYellow: -0.15, temperature: -1, chroma: 0, chromaFactor: 0 }, bias)
    expect(warm.l).toBe(82)
    expect(cool.l).toBe(82)
    expect(warm).toEqual(neutral)
    expect(cool.h).toBeCloseTo(250)
    expect(cool.c).toBeCloseTo(0.015)
  })

  test('applies live tint configuration and token overrides independently', () => {
    let samples = [{ r: 70, g: 120, b: 240, count: 48 }]
    let untinted = deriveArtworkTheme(samples, {
      ...structuredClone(defaultThemeConfiguration),
      light: { ...structuredClone(defaultThemeConfiguration.light), strength: 0 },
    })
    let tinted = deriveArtworkTheme(samples, defaultThemeConfiguration)
    expect(tinted.variables['--gray-20']).not.toBe(untinted.variables['--gray-20'])

    let overridden = deriveArtworkTheme(samples, defaultThemeConfiguration, {
      ...structuredClone(emptyThemeColorOverrides),
      light: { '--gray-20': { l: 88, c: 0.05, h: 140 } },
    })
    expect(lightness(overridden.baseVariables['--gray-20'])).toBe(88)
    expect(chroma(overridden.baseVariables['--gray-20'])).toBe(0.05)
    expect(hue(overridden.baseVariables['--gray-20'])).toBe(140)
    expect(overridden.variables['--gray-20']).not.toBe(overridden.baseVariables['--gray-20'])
  })

  test('chooses a consistent dark scheme from predominantly dark samples', () => {
    let theme = deriveArtworkTheme([
      { r: 16, g: 20, b: 28, count: 42 },
      { r: 48, g: 80, b: 120, count: 4 },
      { r: 224, g: 224, b: 216, count: 2 },
    ])

    expect(theme.mode).toBe('dark')
    expect(lightness(theme.variables['--gray-0'])).toBe(96)
    expect(lightness(theme.variables['--gray-100'])).toBe(23)
    expect(hue(theme.variables['--gray-50'])).toBe(235)
  })

  test('authors dark primitives independently from the light palette', () => {
    let light = deriveArtworkTheme([{ r: 224, g: 224, b: 216, count: 48 }])
    let dark = deriveArtworkTheme([{ r: 16, g: 20, b: 28, count: 48 }])
    expect(light.mode).toBe('light')
    expect(dark.mode).toBe('dark')
    expect(lightness(dark.variables['--gray-10'])).toBe(91)
    expect(lightness(dark.variables['--gray-10'])).not.toBe(lightness(light.variables['--gray-90']))
    expect(dark.variables['--red-50']).not.toBe(light.variables['--red-50'])
  })

  test('uses deduplicated sample frequency when choosing mode', () => {
    let theme = deriveArtworkTheme([
      { r: 16, g: 16, b: 16, count: 47 },
      { r: 240, g: 240, b: 240, count: 1 },
    ])
    expect(theme.mode).toBe('dark')
  })

  test('uses one shared semantic mapping source for runtime themes', () => {
    expect(semanticColorMappings.light['--surface-background']).toEqual({ primitive: '--gray-10' })
    expect(semanticColorMappings.dark['--surface-background']).toEqual({ primitive: '--gray-90' })
    expect(semanticThemeVariables('light')['--text-primary']).toBe('var(--gray-100)')
    expect(semanticThemeVariables('dark')['--shadow-default']).toContain('var(--gray-100) 42%')
  })
})

function lightness(value: string) { return Number(value.match(/oklch\(([\d.]+)%/)?.[1]) }
function chroma(value: string) { return Number(value.match(/oklch\([\d.]+% ([\d.]+)/)?.[1]) }
function hue(value: string) { return Number(value.match(/oklch\([\d.]+% [\d.]+ ([\d.]+)/)?.[1]) }
