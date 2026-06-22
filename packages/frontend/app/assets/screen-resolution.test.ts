import { describe, expect, test } from 'bun:test'

import { getScreenPixelRatio, resolveScreenResolution } from './screen-resolution.ts'

describe('screen resolution', () => {
  test('uses the browser device pixel ratio', () => {
    expect(getScreenPixelRatio({ devicePixelRatio: 2 })).toBe(2)
    expect(getScreenPixelRatio({ devicePixelRatio: 1 })).toBe(1)
    expect(getScreenPixelRatio({ devicePixelRatio: 0 })).toBe(1)
  })

  test('keeps CSS dimensions separate from backing pixels', () => {
    expect(resolveScreenResolution(580, 896, 2)).toEqual({
      cssWidth: 580,
      cssHeight: 896,
      pixelRatio: 2,
      pixelWidth: 1160,
      pixelHeight: 1792,
    })
  })
})
