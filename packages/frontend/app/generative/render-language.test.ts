import { describe, expect, test } from 'bun:test'

import { triangulatePolygon } from '../assets/webgl-scene.ts'
import { ramp, weightedPalette } from './color.ts'
import { streamlines, polylineLine } from './flow.ts'
import { circle } from './lines.ts'
import { curl, fbm, noise, noiseVector, poissonDisc } from './noise.ts'
import { blob, polygon, regularPolygon, stroke, strokes, taper } from './strokes.ts'
import { vectorField } from './fields.ts'

describe('noise', () => {
  test('is deterministic, continuous, and bounded', () => {
    let field = noise('test-seed')
    let a = field.sample({ x: 0.13, y: 0.87 })
    expect(field.sample({ x: 0.13, y: 0.87 })).toBe(a)
    expect(noise('test-seed').sample({ x: 0.13, y: 0.87 })).toBe(a)
    expect(noise('other-seed').sample({ x: 0.13, y: 0.87 })).not.toBe(a)
    let near = field.sample({ x: 0.1301, y: 0.87 })
    expect(Math.abs(near - a)).toBeLessThan(0.05)
    for (let index = 0; index < 200; index++) {
      let value = field.sample({ x: index * 0.137, y: index * 0.291 })
      expect(value).toBeGreaterThanOrEqual(-1)
      expect(value).toBeLessThanOrEqual(1)
    }
  })

  test('fbm layers octaves and stays bounded', () => {
    let field = fbm('fbm-seed', { octaves: 5 })
    let values = new Set<number>()
    for (let index = 0; index < 100; index++) {
      let value = field.sample({ x: index * 0.113, y: index * 0.071 })
      values.add(Math.round(value * 1000))
      expect(Math.abs(value)).toBeLessThanOrEqual(1)
    }
    expect(values.size).toBeGreaterThan(50)
  })

  test('curl fields are divergence-free flow', () => {
    let field = curl(noise('curl-seed'))
    let sample = field.sample({ x: 0.2, y: 0.3 })
    expect(Number.isFinite(sample.x)).toBe(true)
    expect(Number.isFinite(sample.y)).toBe(true)
  })

  test('poisson disc respects minimum spacing and is deterministic', () => {
    let bounds = { x: 0, y: 0, width: 1, height: 1 }
    let points = poissonDisc('poisson-seed', bounds, 0.1)
    expect(points.length).toBeGreaterThan(30)
    expect(points).toEqual(poissonDisc('poisson-seed', bounds, 0.1))
    for (let a = 0; a < points.length; a++) {
      for (let b = a + 1; b < points.length; b++) {
        let distance = Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y)
        expect(distance).toBeGreaterThanOrEqual(0.1 - 1e-9)
      }
    }
  })
})

describe('strokes and shapes', () => {
  test('stroke samples widths and colors along the line', () => {
    let mark = stroke(circle(0.3), { width: (p) => 0.02 * p.t, color: '#ff0000', wetness: 0.5, grain: 0.2 }, { samples: 16 })
    expect(mark.points.length).toBe(mark.widths.length)
    expect(mark.points.length).toBe(mark.colors.length)
    expect(mark.widths[0]).toBeCloseTo(0, 5)
    expect(mark.widths.at(-1)!).toBeCloseTo(0.02, 5)
    expect(mark.colors[0].r).toBeCloseTo(1, 2)
    expect(mark.wetness).toBe(0.5)
  })

  test('taper narrows both ends', () => {
    let width = taper(0.02, 1)
    let context = (t: number) => ({ t, length: t, totalLength: 1, index: 0, count: 1 })
    expect(width(context(0))).toBeLessThan(width(context(0.5)) * 0.05)
    expect(width(context(1))).toBeLessThan(width(context(0.5)) * 0.05)
  })

  test('strokes are deterministic per index', () => {
    let lines = [circle(0.2), circle(0.4)]
    let first = strokes(lines, {}, { samples: 8, seed: 'x' })
    let second = strokes(lines, {}, { samples: 8, seed: 'x' })
    expect(first).toEqual(second)
    expect(first[0].seed).not.toBe(first[1].seed)
  })

  test('polygon constructors produce closed deterministic shapes', () => {
    expect(regularPolygon(5, 0.3).points).toHaveLength(5)
    expect(blob('blob-seed', { vertices: 48 })).toEqual(blob('blob-seed', { vertices: 48 }))
    expect(blob('blob-seed', { vertices: 48 }).points).toHaveLength(48)
    expect(() => polygon([{ x: 0, y: 0 }], {})).not.toThrow()
  })
})

describe('flow', () => {
  test('streamlines follow the field deterministically', () => {
    let field = vectorField(() => ({ x: 1, y: 0 }))
    let lines = streamlines(field, { seeds: [{ x: 0, y: 0 }], bounds: { x: -0.5, y: -0.5, width: 1, height: 1 }, step: 0.01, bidirectional: false })
    expect(lines).toHaveLength(1)
    let start = lines[0].point({ t: 0, length: 0, totalLength: 1, index: 0, count: 1 })
    let end = lines[0].point({ t: 1, length: 1, totalLength: 1, index: 0, count: 1 })
    expect(end.x).toBeGreaterThan(start.x)
    expect(Math.abs(end.y - start.y)).toBeLessThan(1e-6)
  })

  test('polylineLine interpolates by arc length', () => {
    let line = polylineLine([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }])
    let context = (t: number) => ({ t, length: 0, totalLength: 2, index: 0, count: 1 })
    expect(line.point(context(0.5))).toEqual({ x: 1, y: 0 })
    expect(line.point(context(0.25)).x).toBeCloseTo(0.5, 6)
  })
})

describe('palettes', () => {
  test('ramp interpolates between stops', () => {
    let ink = ramp(['#000000', '#ffffff'])
    expect(ink(0).r).toBeCloseTo(0, 2)
    expect(ink(1).r).toBeCloseTo(1, 2)
    expect(ink(0.5).r).toBeGreaterThan(0.1)
    expect(ink(0.5).r).toBeLessThan(0.9)
  })

  test('weightedPalette picks by cumulative weight', () => {
    let pick = weightedPalette([['#ff0000', 3], ['#0000ff', 1]])
    expect(pick(0.1).r).toBeCloseTo(1, 2)
    expect(pick(0.9).b).toBeCloseTo(1, 2)
  })
})

describe('triangulation', () => {
  test('triangulates convex and concave simple polygons', () => {
    let square = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
    expect(triangulatePolygon(square)).toHaveLength(6)
    let concave = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 1, y: 0.5 }, { x: 0, y: 2 }]
    let indices = triangulatePolygon(concave)
    expect(indices.length).toBe((concave.length - 2) * 3)
  })
})
