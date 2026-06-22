import { describe, expect, test } from 'bun:test'

import { deriveArtworkTheme } from './artwork-theme.ts'

describe('artwork theme', () => {
  test('uses cool whites for cool artwork and warm whites for warm artwork', () => {
    let blue = deriveArtworkTheme([{ r: 208, g: 224, b: 248, count: 40 }, { r: 32, g: 80, b: 160, count: 8 }])
    let rose = deriveArtworkTheme([{ r: 248, g: 224, b: 224, count: 40 }, { r: 160, g: 48, b: 64, count: 8 }])

    expect(blue.mode).toBe('light')
    expect(rose.mode).toBe('light')
    expect(lightness(blue.variables['--surface-sidebar'])).toBe(96)
    expect(lightness(rose.variables['--surface-sidebar'])).toBe(96)
    expect(blue.variables['--surface-sidebar']).not.toBe(rose.variables['--surface-sidebar'])
    expect(hue(blue.variables['--surface-sidebar'])).toBe(250)
    expect(hue(rose.variables['--surface-sidebar'])).toBe(75)
    expect(chroma(blue.variables['--surface-sidebar'])).toBeLessThanOrEqual(0.013)
    expect(lightness(blue.variables['--artwork-border'])).toBe(76)
    expect(lightness(blue.variables['--processing-shimmer'])).toBe(100)
  })

  test('uses colorfulness to keep neutral artwork nearly gray', () => {
    let neutral = deriveArtworkTheme([{ r: 220, g: 220, b: 218, count: 48 }])
    let colorful = deriveArtworkTheme([{ r: 70, g: 120, b: 240, count: 48 }])
    expect(chroma(neutral.variables['--surface-sidebar'])).toBeLessThan(chroma(colorful.variables['--surface-sidebar']))
  })

  test('chooses a consistent dark scheme from predominantly dark samples', () => {
    let theme = deriveArtworkTheme([
      { r: 16, g: 20, b: 28, count: 42 },
      { r: 48, g: 80, b: 120, count: 4 },
      { r: 224, g: 224, b: 216, count: 2 },
    ])

    expect(theme.mode).toBe('dark')
    expect(lightness(theme.variables['--surface-workspace'])).toBe(23)
    expect(lightness(theme.variables['--ink'])).toBe(94)
    expect(lightness(theme.variables['--artwork-border'])).toBe(35.5)
    expect(lightness(theme.variables['--processing-border'])).toBe(22)
    expect(lightness(theme.variables['--processing-shimmer'])).toBe(42)
    expect(lightness(theme.variables['--surface-sidebar'])).toBeLessThan(lightness(theme.variables['--ink']))
  })

  test('uses deduplicated sample frequency when choosing mode', () => {
    let theme = deriveArtworkTheme([
      { r: 16, g: 16, b: 16, count: 47 },
      { r: 240, g: 240, b: 240, count: 1 },
    ])
    expect(theme.mode).toBe('dark')
  })
})

function lightness(value: string) { return Number(value.match(/oklch\(([\d.]+)%/)?.[1]) }
function chroma(value: string) { return Number(value.match(/oklch\([\d.]+% ([\d.]+)/)?.[1]) }
function hue(value: string) { return Number(value.match(/oklch\([\d.]+% [\d.]+ ([\d.]+)/)?.[1]) }
