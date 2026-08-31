import { at, progress, type NumberSignal, type Progress, type Signal, type Vec2Signal } from './signals.ts'
import { lerp } from './math.ts'
import type { Vec2 } from './types.ts'

export interface ParametricLine {
  point(context: Progress): Vec2
  ribbonWidth?: NumberSignal
  instance?: ConstructionInstance
  /** Parameter values of sharp corners, so fills and outlines hit them exactly. */
  cornerParameters?: number[]
}

export interface ConstructionInstance<Attributes extends Record<string, unknown> = Record<string, unknown>> {
  index: number
  count: number
  t: number
  attributes: Attributes
}

export interface InstanceTransform {
  translate?: Vec2
  scale?: number | Vec2
  rotate?: number
}

export interface SampledLine {
  points: Vec2[]
  progress: Progress[]
  length: number
}

export interface LineModifier {
  line: ParametricLine
  weight?: NumberSignal
  size?: NumberSignal
}

/** Straight line between two points. Does not accept another ParametricLine or an options object. */
export const line = (from: Vec2Signal = { x: -0.5, y: 0 }, to: Vec2Signal = { x: 0.5, y: 0 }): ParametricLine => ({
  point(context) {
    let start = at(from, context)
    let end = at(to, context)
    return { x: lerp(start.x, end.x, context.t), y: lerp(start.y, end.y, context.t) }
  },
})

/** Circular arc around the origin. `turns` above 1 wraps multiple times; below 1 draws a partial arc. */
export const circle = (radius: NumberSignal = 0.5, turns: NumberSignal = 1, phase: NumberSignal = 0): ParametricLine => ({
  point(context) {
    let angle = context.t * Math.PI * 2 * at(turns, context) + at(phase, context)
    let r = at(radius, context)
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r }
  },
})

/** Spiral around the origin: a circle whose radius follows a signal, growing linearly from the center by default. */
export const spiral = (radius: NumberSignal = (p) => p.t * 0.5, turns: NumberSignal = 3, phase: NumberSignal = 0): ParametricLine => ({
  point(context) {
    let angle = context.t * Math.PI * 2 * at(turns, context) + at(phase, context)
    let r = at(radius, context)
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r }
  },
})

/** Horizontal triangle wave from x -0.5 to 0.5 with sharp-cornered peaks. */
export const zigzag = (amplitude: NumberSignal = 0.15, frequency: NumberSignal = 8): ParametricLine => ({
  point(context) {
    let cycles = context.t * at(frequency, context)
    let triangle = Math.abs((cycles % 1) * 2 - 1) * 2 - 1
    return { x: context.t - 0.5, y: triangle * at(amplitude, context) }
  },
})

/** Arguments are positional: wave(amplitude, frequency, phase). */
export const wave = (amplitude: NumberSignal = 0.15, frequency: NumberSignal = 4, phase: NumberSignal = 0): ParametricLine => ({
  point(context) {
    return {
      x: context.t - 0.5,
      y: Math.sin(context.t * Math.PI * 2 * at(frequency, context) + at(phase, context)) * at(amplitude, context),
    }
  },
})

/** Axis-aligned rectangle outline centered on the origin, traced clockwise from the top-left corner. */
export const box = (width: NumberSignal = 1, height: NumberSignal = 1): ParametricLine => ({
  cornerParameters: [0, 0.25, 0.5, 0.75, 1],
  point(context) {
    let w = at(width, context)
    let h = at(height, context)
    let distance = context.t * 4
    let side = Math.min(3, Math.floor(distance))
    let local = distance - side
    if (side === 0) return { x: lerp(-w / 2, w / 2, local), y: -h / 2 }
    if (side === 1) return { x: w / 2, y: lerp(-h / 2, h / 2, local) }
    if (side === 2) return { x: lerp(w / 2, -w / 2, local), y: h / 2 }
    return { x: -w / 2, y: lerp(h / 2, -h / 2, local) }
  },
})

/** Square outline centered on the origin: box() with equal sides. */
export const square = (size: NumberSignal = 1): ParametricLine => box(size, size)

/** Regular polygon outline centered on the origin: ngon(6, 0.3) is a hexagon. */
export const ngon = (sides = 6, radius = 0.5, phase = 0): ParametricLine => closedPolyline(
  Array.from({ length: Math.max(3, Math.round(sides)) }, (_, index) => {
    let angle = (index / Math.max(3, Math.round(sides))) * Math.PI * 2 + phase - Math.PI / 2
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
  }),
)

/** Star outline centered on the origin, alternating between outer and inner radii. */
export const star = (points = 5, outer = 0.5, inner = 0.2, phase = 0): ParametricLine => closedPolyline(
  Array.from({ length: Math.max(2, Math.round(points)) * 2 }, (_, index) => {
    let count = Math.max(2, Math.round(points)) * 2
    let angle = (index / count) * Math.PI * 2 + phase - Math.PI / 2
    let radius = index % 2 === 0 ? outer : inner
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
  }),
)

/** A closed piecewise-linear shape through explicit corner points. */
export function closedPolyline(corners: Vec2[]): ParametricLine {
  if (corners.length < 3) throw new RangeError('A closed shape requires at least three corners')
  let count = corners.length
  return {
    cornerParameters: Array.from({ length: count + 1 }, (_, index) => index / count),
    point(context) {
      let distance = Math.min(0.999999, Math.max(0, context.t)) * count
      let index = Math.floor(distance)
      let start = corners[index]
      let end = corners[(index + 1) % count]
      return { x: lerp(start.x, end.x, distance - index), y: lerp(start.y, end.y, distance - index) }
    },
  }
}

/** Give a line an intrinsic width so brushes paint it as a band instead of a hairline; width may vary along the line. */
export const ribbon = (source: ParametricLine, options: { width?: NumberSignal } = {}): ParametricLine => ({
  point: (context) => source.point(context),
  ribbonWidth: options.width ?? 0.1,
  instance: source.instance,
  cornerParameters: source.cornerParameters,
})

/**
 * Lissajous figure: closed looping curves from two sine frequencies (a, b).
 * Delta shifts the crossing pattern.
 */
export const lissajous = (a: NumberSignal = 3, b: NumberSignal = 2, delta: NumberSignal = Math.PI / 2, radius: NumberSignal = 0.5): ParametricLine => ({
  point(context) {
    let angle = context.t * Math.PI * 2
    let r = at(radius, context)
    return { x: Math.sin(at(a, context) * angle + at(delta, context)) * r, y: Math.sin(at(b, context) * angle) * r }
  },
})

/**
 * Weighted point-wise sum of up to five lines, e.g. a wave added onto a circle.
 * Pass [line, weight] tuples to control each contribution; weights may be signals.
 */
export function combineLines(...inputs: Array<ParametricLine | [ParametricLine, NumberSignal]>): ParametricLine {
  if (inputs.length === 0 || inputs.length > 5) throw new RangeError('Combine between 1 and 5 lines')
  let entries = inputs.map((input) => Array.isArray(input) ? input : [input, 1] as [ParametricLine, NumberSignal])
  return {
    point(context) {
      return entries.reduce((sum, [source, weight]) => {
        let value = source.point(context)
        let amount = at(weight, context)
        return { x: sum.x + value.x * amount, y: sum.y + value.y * amount }
      }, { x: 0, y: 0 })
    },
  }
}

/** Wrap a line as a stackLines() modifier with optional weight and size signals. */
export const modifier = (
  line: ParametricLine,
  options: { weight?: NumberSignal; size?: NumberSignal } = {},
): LineModifier => ({ line, ...options })

/**
 * Deforms a base line with virtual modifier lines while preserving the base line's bounds.
 * A modifier contributes only its deviation from the straight line joining its endpoints.
 */
export function stackLines(
  base: ParametricLine,
  ...modifiers: LineModifier[]
): ParametricLine {
  if (modifiers.length > 4) throw new RangeError('Stack supports one base and up to four modifiers')
  let raw: ParametricLine = {
    point(context) {
      let result = base.point(context)
      for (let modifier of modifiers) {
        let start = modifier.line.point(progress(0, context))
        let end = modifier.line.point(progress(1, context))
        let current = modifier.line.point(context)
        let baseline = {
          x: lerp(start.x, end.x, context.t),
          y: lerp(start.y, end.y, context.t),
        }
        let influence = at(modifier.weight ?? 1, context) * at(modifier.size ?? 1, context)
        result = {
          x: result.x + (current.x - baseline.x) * influence,
          y: result.y + (current.y - baseline.y) * influence,
        }
      }
      return result
    },
  }
  return fitLineToBounds(raw, boundsOfLine(base))
}

export interface LineBounds {
  x: number
  y: number
  width: number
  height: number
}

/** Sampled axis-aligned bounding box of a line. */
export function boundsOfLine(source: ParametricLine, samples = 2048): LineBounds {
  let points = Array.from({ length: samples }, (_, index) =>
    source.point(progress(index / (samples - 1), { index, count: samples })),
  )
  let xs = points.map((point) => point.x)
  let ys = points.map((point) => point.y)
  let minimumX = Math.min(...xs)
  let maximumX = Math.max(...xs)
  let minimumY = Math.min(...ys)
  let maximumY = Math.max(...ys)
  return { x: minimumX, y: minimumY, width: maximumX - minimumX, height: maximumY - minimumY }
}

/** Uniformly rescale and translate a line so its bounding box exactly fills the target bounds. */
export function fitLineToBounds(source: ParametricLine, target: LineBounds): ParametricLine {
  let sourceBounds = boundsOfLine(source)
  return {
    point(context) {
      let value = source.point(context)
      return {
        x: target.x + normalize(value.x, sourceBounds.x, sourceBounds.width) * target.width,
        y: target.y + normalize(value.y, sourceBounds.y, sourceBounds.height) * target.height,
      }
    },
  }
}

function normalize(value: number, start: number, size: number): number {
  return size === 0 ? 0.5 : (value - start) / size
}

/** Rotation is in radians. Scale is uniform. */
export function transformLine(source: ParametricLine, options: { rotate?: NumberSignal; translate?: Vec2Signal; scale?: NumberSignal } = {}): ParametricLine {
  let output: ParametricLine = {
    point(context) {
      let value = source.point(context)
      let scale = at(options.scale ?? 1, context)
      let angle = at(options.rotate ?? 0, context)
      let translation = at(options.translate ?? { x: 0, y: 0 }, context)
      let x = value.x * scale
      let y = value.y * scale
      return {
        x: x * Math.cos(angle) - y * Math.sin(angle) + translation.x,
        y: x * Math.sin(angle) + y * Math.cos(angle) + translation.y,
      }
    },
  }
  output.ribbonWidth = source.ribbonWidth
  output.instance = source.instance
  output.cornerParameters = source.cornerParameters
  return output
}

/**
 * Repeat one shape into `count` independently transformed copies. Each copy
 * gets per-instance attributes and a translate / scale / rotate transform
 * driven by its index and normalized t.
 */
export function repeatInstances<Attributes extends Record<string, unknown> = Record<string, unknown>>(
  shape: ParametricLine,
  options: {
    count: number
    attributes?: (instance: Omit<ConstructionInstance<Attributes>, 'attributes'>) => Attributes
    transform?: (instance: ConstructionInstance<Attributes>) => InstanceTransform
  },
): ParametricLine[] {
  let count = Math.max(0, Math.round(options.count))
  return Array.from({ length: count }, (_, index) => {
    let t = count === 1 ? 0.5 : index / (count - 1)
    let base = { index, count, t }
    let instance: ConstructionInstance<Attributes> = {
      ...base,
      attributes: options.attributes?.(base) ?? {} as Attributes,
    }
    let transform = options.transform?.(instance) ?? {}
    let scale = transform.scale ?? 1
    let scaleVector = typeof scale === 'number' ? { x: scale, y: scale } : scale
    let angle = transform.rotate ?? 0
    let translation = transform.translate ?? { x: 0, y: 0 }
    return {
      instance,
      cornerParameters: shape.cornerParameters,
      ribbonWidth: shape.ribbonWidth
        ? (context) => at(shape.ribbonWidth!, context) * Math.abs(scaleVector.y)
        : undefined,
      point(context) {
        let point = shape.point(context)
        let x = point.x * scaleVector.x
        let y = point.y * scaleVector.y
        return {
          x: x * Math.cos(angle) - y * Math.sin(angle) + translation.x,
          y: x * Math.sin(angle) + y * Math.cos(angle) + translation.y,
        }
      },
    }
  })
}

/** Evaluate a line into explicit points with arc-length progress, for when you need the raw coordinates. */
export function sampleLine(source: ParametricLine, count = 512): SampledLine {
  if (count < 2) throw new RangeError('A line requires at least two samples')
  // Sharp corners are sampled exactly so polygons and strokes stay crisp.
  let parameters = new Set(Array.from({ length: count }, (_, index) => index / (count - 1)))
  for (let corner of source.cornerParameters ?? []) parameters.add(Math.min(1, Math.max(0, corner)))
  let ordered = [...parameters].sort((a, b) => a - b)
  let raw = ordered.map((t, index) => source.point(progress(t, { index, count: ordered.length })))
  let distances = [0]
  for (let index = 1; index < raw.length; index++) {
    distances.push(distances[index - 1] + Math.hypot(raw[index].x - raw[index - 1].x, raw[index].y - raw[index - 1].y))
  }
  let totalLength = distances.at(-1) ?? 0
  return {
    points: raw,
    length: totalLength,
    progress: raw.map((_, index) => progress(index / (raw.length - 1), { length: distances[index], totalLength, index, count: raw.length })),
  }
}

/**
 * Stamp copies of a shape at evenly spaced points along a guide line, rotated
 * to follow the guide's direction unless `align` is false. Scale and rotate
 * signals vary per copy.
 */
export function repeatAlong(shape: ParametricLine, guide: ParametricLine, options: { count: NumberSignal; scale?: NumberSignal; rotate?: NumberSignal; align?: boolean } ): ParametricLine[] {
  let count = Math.max(0, Math.round(at(options.count, progress())))
  return Array.from({ length: count }, (_, index) => {
    let t = count === 1 ? 0.5 : index / (count - 1)
    let context = progress(t, { index, count })
    let center = guide.point(context)
    let epsilon = 0.0001
    let before = guide.point(progress(Math.max(0, t - epsilon), { index, count }))
    let after = guide.point(progress(Math.min(1, t + epsilon), { index, count }))
    let tangent = Math.atan2(after.y - before.y, after.x - before.x)
    return transformLine(shape, {
      translate: center,
      scale: at(options.scale ?? 1, context),
      rotate: at(options.rotate ?? 0, context) + (options.align === false ? 0 : tangent),
    })
  })
}
