import { describe, expect, test } from 'bun:test'

import {
  color,
  combine,
  composeScene,
  elements,
  exponentialCoverage,
  filterElements,
  gaussianField,
  inset,
  mapAttributes,
  palette,
  pointLayer,
  random,
  randomFor,
  rectangle,
  rectangleLayer,
  remap,
  samplePalette,
  mixColor,
  mixOklch,
  oklab,
  oklch,
  toOklch,
  withAlpha,
  samplePointsInRects,
  scene,
  frame,
  subdivideRectangle,
} from './index.ts'

describe('deterministic randomness', () => {
  test('forked namespaces do not depend on unrelated stream consumption', () => {
    let first = random('root')
    first.float()
    first.float()
    expect(first.fork('shape').float()).toBe(random('root').fork('shape').float())
    expect(randomFor('root', 'shape', 4).float()).toBe(randomFor('root', 'shape', 4).float())
  })
})

describe('collections and transforms', () => {
  test('preserves IDs and does not mutate source geometry', () => {
    let source = elements([{ id: 'a', geometry: rectangle(0, 0, 1, 1), attributes: { depth: 1 } }])
    let transformed = inset(source, 0.1)
    expect(transformed[0].id).toBe('a')
    expect(transformed[0].geometry).toEqual(rectangle(0.1, 0.1, 0.8, 0.8))
    expect(source[0].geometry).toEqual(rectangle(0, 0, 1, 1))
    let styled = mapAttributes(transformed, (element) => ({ weight: element.attributes.depth * 2 }))
    expect(styled[0].attributes).toEqual({ depth: 1, weight: 2 })
    expect(filterElements(styled, (element) => element.attributes.weight === 2)).toHaveLength(1)
    expect(combine(source, source)).toHaveLength(2)
  })
})

describe('fields and sampling', () => {
  test('samples more points near a Gaussian center', () => {
    let regions = elements([{ id: 'region', geometry: rectangle(0, 0, 1, 1), attributes: {} }])
    let field = gaussianField({ center: { x: 0, y: 0.5 }, spread: { x: 0.2, y: 1 } })
    let points = samplePointsInRects(regions, {
      seed: 'field', candidatesPerArea: 20_000, field: () => field,
      acceptance: (value) => exponentialCoverage(4, value),
    })
    let near = points.filter((point) => point.geometry.x < 0.25).length
    let far = points.filter((point) => point.geometry.x > 0.75).length
    expect(near).toBeGreaterThan(far * 8)
  })

  test('fields are callable and equivalent to .sample', () => {
    let field = gaussianField({ center: { x: 0, y: 0 }, spread: { x: 1, y: 1 } })
    let point = { x: 0.3, y: -0.2 }
    expect(field(point)).toBe(field.sample(point))
  })
})

describe('recursive subdivision', () => {
  test('conserves area before inset', () => {
    let rectangles = subdivideRectangle(rectangle(0, 0, 1, 1), { seed: 'area', maxDepth: 6 })
    let total = rectangles.reduce((sum, element) => sum + element.geometry.width * element.geometry.height, 0)
    expect(total).toBeCloseTo(1, 12)
    expect(new Set(rectangles.map((element) => element.id)).size).toBe(rectangles.length)
  })
})

describe('appearance and scenes', () => {
  test('maps palettes and composes typed layers', () => {
    let colors = palette(['#000000', '#ffffff'])
    expect(samplePalette(colors, 0.5).r).toBeCloseTo(0.3886, 3)
    expect(remap(5, [0, 10], [0, 1])).toBe(0.5)
    let rectangles = elements([{ id: 'r', geometry: rectangle(0, 0, 1, 1), attributes: {} }])
    let points = elements([{ id: 'p', geometry: { x: 0.5, y: 0.5 }, attributes: {} }])
    let output = composeScene(scene({ background: '#eeeeee' }), [
      { rectangles: rectangleLayer(rectangles, { color: '#000000' }) },
      { points: pointLayer(points, { radius: 0.01, color: color('#ffffff') }) },
    ])
    expect(output.rectangles).toHaveLength(1)
    expect(output.points).toHaveLength(1)
  })

  test('uses isotropic framing unless non-uniform scale is explicit', () => {
    let base = scene()
    expect(base.camera.center).toEqual({ x: 0, y: 0 })
    expect(base.camera.scale).toEqual({ x: 1, y: 1 })
    expect(frame(base, { scale: 2 }).camera.scale).toEqual({ x: 2, y: 2 })
    expect(frame(base, { scale: { x: 2, y: 1 } }).camera.scale).toEqual({ x: 2, y: 1 })
  })
})

describe('perceptual color', () => {
  test('parses OKLab and OKLCH into sRGB output', () => {
    expect(color('oklab(62.8% 0.225 0.126)')).toMatchObject({ r: expect.any(Number), g: expect.any(Number), b: expect.any(Number), a: 1 })
    let red = color('oklch(62.8% 0.258 29.23)')
    expect(red.r).toBeCloseTo(1, 2)
    expect(red.g).toBeCloseTo(0, 2)
    expect(red.b).toBeCloseTo(0, 2)
  })

  test('constructs typed colors and maps out-of-gamut chroma', () => {
    let mapped = color(oklch(0.7, 0.5, 140))
    expect(Object.values(mapped).every((channel) => channel >= 0 && channel <= 1)).toBe(true)
    expect(color(oklab(1, 0, 0)).r).toBeCloseTo(1, 12)
  })

  test('composes authored alpha with mark opacity', () => {
    expect(withAlpha('oklch(60% 0.2 280 / 40%)', 0.5).a).toBeCloseTo(0.2)
  })

  test('converts and interpolates perceptually', () => {
    expect(toOklch('#ffffff').l).toBeCloseTo(1, 5)
    expect(mixColor('#000000', '#ffffff', 0.5).r).toBeCloseTo(0.3886, 3)
    expect(toOklch(mixOklch('oklch(70% 0.1 350)', 'oklch(70% 0.1 10)', 0.5)).h).toBeCloseTo(0, 0)
  })
})
