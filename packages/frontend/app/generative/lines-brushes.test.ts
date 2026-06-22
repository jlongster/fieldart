import { describe, expect, test } from 'bun:test'

import {
  art,
  at,
  box,
  boundsOfLine,
  chromaticAberration,
  circle,
  combineLines,
  dither,
  line,
  progress,
  repeatAlong,
  repeatInstances,
  ribbon,
  roundBrush,
  sampleLine,
  square,
  stippleBrush,
  spiral,
  stackLines,
  modifier,
  transformLine,
  zigzag,
} from './index.ts'
import { appendIntegerToHash, hashSeed, randomFloatFromState, randomFor } from './random.ts'

describe('signals and parametric lines', () => {
  test('evaluates every parameter against normalized progress', () => {
    expect(at((p) => p.t * 4, progress(0.25))).toBe(1)
    expect(circle((p) => p.t + 1).point(progress(0)).x).toBe(1)
  })

  test('combines weighted lines with dynamic influence', () => {
    let combined = combineLines(
      [circle(1), 1],
      [zigzag(1, 2), (p) => p.t],
    )
    let start = combined.point(progress(0))
    let end = combined.point(progress(1))
    expect(start).toEqual(circle(1).point(progress(0)))
    expect(end.y).not.toBeCloseTo(circle(1).point(progress(1)).y)
  })

  test('stacks modifiers while preserving base bounds and closure', () => {
    let base = circle(0.2)
    let lightlyModified = stackLines(
      base,
      modifier(zigzag(0.2, 8), { weight: 0.2, size: 0.5 }),
    )
    let heavilyModified = stackLines(
      base,
      modifier(zigzag(0.2, 8), { weight: 2, size: 3 }),
    )
    for (let shape of [lightlyModified, heavilyModified]) {
      let bounds = boundsOfLine(shape)
      let baseBounds = boundsOfLine(base)
      expect(bounds.x).toBeCloseTo(baseBounds.x, 5)
      expect(bounds.y).toBeCloseTo(baseBounds.y, 5)
      expect(bounds.width).toBeCloseTo(baseBounds.width, 5)
      expect(bounds.height).toBeCloseTo(baseBounds.height, 5)
      expect(shape.point(progress(1)).x).toBeCloseTo(shape.point(progress(0)).x, 10)
      expect(shape.point(progress(1)).y).toBeCloseTo(shape.point(progress(0)).y, 10)
    }
  })

  test('tracks arc length and transforms lines', () => {
    let sampled = sampleLine(transformLine(box(1, 1), { translate: { x: 0.5, y: 0.5 } }), 401)
    expect(sampled.length).toBeCloseTo(4, 2)
    expect(sampled.progress.at(-1)?.length).toBeCloseTo(4, 2)
  })

  test('circle is closed with identical start and end coordinates', () => {
    let shape = circle(0.2)
    let start = shape.point(progress(0))
    let end = shape.point(progress(1))
    expect(end.x).toBeCloseTo(start.x, 12)
    expect(end.y).toBeCloseTo(start.y, 12)
  })

  test('creates a closed square with constant or dynamic size', () => {
    let shape = square(0.4)
    let bounds = boundsOfLine(shape)
    expect(bounds.width).toBeCloseTo(0.4, 5)
    expect(bounds.height).toBeCloseTo(0.4, 5)
    expect(shape.point(progress(1))).toEqual(shape.point(progress(0)))

    let dynamic = square((p) => 0.2 + p.t * 0.2)
    expect(dynamic.point(progress(0)).x).toBeCloseTo(-0.1)
    expect(dynamic.point(progress(0.5)).x).toBeCloseTo(0.15)
  })

  test('repeats shapes along a guide with stable count', () => {
    let repeated = repeatAlong(circle(0.05), spiral((p) => p.t, 2), { count: 7 })
    expect(repeated).toHaveLength(7)
    expect(repeated[0].point(progress(0)).x).not.toBe(repeated[6].point(progress(0)).x)
    expect(repeatAlong(circle(0.05), spiral(), { count: 0 })).toHaveLength(0)
  })

  test('repeats ribbons with stable attributes and per-instance transforms', () => {
    let repeated = repeatInstances(ribbon(line(), { width: 1 }), {
      count: 3,
      attributes: (instance) => ({ row: instance.index }),
      transform: (instance) => ({ translate: { x: 0, y: instance.t - 0.5 }, scale: { x: 0.4, y: 0.02 } }),
    })
    expect(repeated).toHaveLength(3)
    expect(repeated[1].instance?.attributes).toEqual({ row: 1 })
    expect(repeated[1].point(progress(0.5))).toEqual({ x: 0, y: 0 })
    expect(at(repeated[1].ribbonWidth!, progress(0.5))).toBeCloseTo(0.02)
  })
})

describe('brushes and artwork composition', () => {
  test('extends candidate seed hashes without constructing address strings', () => {
    let prefix = hashSeed('art:candidate:')
    for (let candidate of [0, 1, 9, 10, 999, 1_000_000]) {
      expect(appendIntegerToHash(prefix, candidate)).toBe(hashSeed(`art:candidate:${candidate}`))
      let state = appendIntegerToHash(prefix, candidate) + 0x6d2b79f5
      expect(randomFloatFromState(state)).toBe(randomFor('art', 'candidate', candidate).float())
    }
  })

  test('uses dynamic brush parameters along the line', () => {
    let marks = roundBrush({ size: (p) => 0.001 + p.t * 0.01, softness: (p) => p.t * 2, spacing: 0.01 }).paint(box(), { samples: 500 })
    expect(marks.length).toBeGreaterThan(100)
    expect(marks.at(-1)!.radius).toBeGreaterThan(marks[0].radius)
    expect(marks.at(-1)!.softness).toBeGreaterThan(marks[0].softness)
  })

  test('fills ribbon envelopes with instance-aware deterministic stippling', () => {
    let shape = repeatInstances(ribbon(line(), { width: 0.1 }), {
      count: 1,
      attributes: () => ({ direction: -1 }),
    })[0]
    let brush = stippleBrush({
      candidatesPerArea: 10_000,
      softness: 0,
      color: 'oklch(60% 0.2 280 / 40%)',
      opacity: 0.5,
      density: (context) => context.instance?.attributes.direction === -1 && context.path.t > 0.5 ? 1 : 0,
    })
    let first = brush.paint(shape, { seed: 'stipple', samples: 100 })
    let second = brush.paint(shape, { seed: 'stipple', samples: 100 })
    expect(first).toEqual(second)
    expect(first.length).toBeGreaterThan(100)
    expect(first.every((mark) => mark.position.x > 0)).toBe(true)
    expect(first.every((mark) => Math.abs(mark.position.y) <= 0.05)).toBe(true)
    expect(first.every((mark) => mark.softness === 0)).toBe(true)
    expect(first.every((mark) => Math.abs(mark.color.a - 0.2) < 1e-12)).toBe(true)
  })

  test('builds construction brush and post stages tersely', () => {
    let output = art()
      .paper('#f3edda')
      .frame({ scale: 1.2 })
      .construct(combineLines([circle(0.2), 1], [zigzag(0.02, 8), 0.3]))
      .brush(roundBrush({ size: 0.002, color: '#111111' }))
      .post(dither(0.2), chromaticAberration(0.001))
      .build({ samples: 300, seed: 'test' })
    expect(output.points.length).toBeGreaterThan(100)
    expect(output.effects.map((effect) => effect.kind)).toEqual(['dither', 'chromatic-aberration'])
    expect(output.camera.center).toEqual({ x: 0, y: 0 })
    expect(output.camera.scale).toEqual({ x: 1.2, y: 1.2 })
  })
})
