import { color, withAlpha } from './color.ts'
import { appendIntegerToHash, hashSeed, randomFloatFromState, randomFor } from './random.ts'
import { at, progress, type ColorSignal, type NumberSignal } from './signals.ts'
import { sampleLine, type ParametricLine } from './lines.ts'
import type { BlendMode, ColorValue, PointMark, Vec2 } from './types.ts'

export interface Brush {
  paint(line: ParametricLine, options?: { samples?: number; seed?: string }): PointMark[]
}

interface BrushOptions {
  size?: NumberSignal
  color?: ColorSignal
  opacity?: NumberSignal
  spacing?: NumberSignal
  jitter?: NumberSignal
  softness?: NumberSignal
  /** `multiply` multiplies color components where marks overlap. */
  blend?: BlendMode
}

export interface StippleContext {
  path: ReturnType<typeof progress>
  across: number
  instance: ParametricLine['instance']
}

export function roundBrush(options: BrushOptions = {}): Brush {
  return {
    paint(source, paintOptions = {}) {
      let sampled = sampleLine(source, paintOptions.samples ?? 1024)
      let marks: PointMark[] = []
      let nextDistance = 0
      let seed = paintOptions.seed ?? 'brush'
      for (let index = 0; index < sampled.points.length; index++) {
        let context = sampled.progress[index]
        if (context.length + 1e-9 < nextDistance) continue
        let random = randomFor(seed, 'stamp', marks.length)
        let jitter = at(options.jitter ?? 0, context)
        marks.push({
          blend: options.blend,
          position: {
            x: sampled.points[index].x + random.range(-jitter, jitter),
            y: sampled.points[index].y + random.range(-jitter, jitter),
          },
          radius: at(options.size ?? 0.003, context) * random.range(0.9, 1.1),
          softness: Math.max(0, at(options.softness ?? 1, context)),
          color: withAlpha(at(options.color ?? '#171713', context), at(options.opacity ?? 1, context)),
        })
        nextDistance = context.length + Math.max(0.00005, at(options.spacing ?? 0.002, context))
      }
      return marks
    },
  }
}

export function sprayBrush(options: BrushOptions & { spread?: NumberSignal; density?: NumberSignal } = {}): Brush {
  return {
    paint(source, paintOptions = {}) {
      let sampled = sampleLine(source, paintOptions.samples ?? 768)
      let marks: PointMark[] = []
      let seed = paintOptions.seed ?? 'spray'
      for (let index = 0; index < sampled.points.length; index++) {
        let context = sampled.progress[index]
        let count = Math.max(0, Math.round(at(options.density ?? 3, context)))
        let tangent = tangentAt(sampled.points, index)
        let normal = { x: -tangent.y, y: tangent.x }
        for (let particle = 0; particle < count; particle++) {
          let random = randomFor(seed, index, particle)
          let offset = gaussianRandom(random.float(), random.float()) * at(options.spread ?? 0.01, context)
          marks.push({
          blend: options.blend,
            position: {
              x: sampled.points[index].x + normal.x * offset + random.range(-1, 1) * at(options.jitter ?? 0.001, context),
              y: sampled.points[index].y + normal.y * offset + random.range(-1, 1) * at(options.jitter ?? 0.001, context),
            },
            radius: at(options.size ?? 0.0012, context) * random.range(0.55, 1.35),
            softness: Math.max(0, at(options.softness ?? 1, context)),
            color: withAlpha(at(options.color ?? '#171713', context), at(options.opacity ?? 0.75, context)),
          })
        }
      }
      return marks
    },
  }
}

export function bristleBrush(options: BrushOptions & { width?: NumberSignal; bristles?: NumberSignal } = {}): Brush {
  return {
    paint(source, paintOptions = {}) {
      let sampled = sampleLine(source, paintOptions.samples ?? 1024)
      let marks: PointMark[] = []
      let seed = paintOptions.seed ?? 'bristle'
      for (let index = 0; index < sampled.points.length; index++) {
        let context = sampled.progress[index]
        let tangent = tangentAt(sampled.points, index)
        let normal = { x: -tangent.y, y: tangent.x }
        let count = Math.max(1, Math.round(at(options.bristles ?? 5, context)))
        for (let bristle = 0; bristle < count; bristle++) {
          let random = randomFor(seed, 'bristle', bristle)
          let normalized = count === 1 ? 0 : bristle / (count - 1) - 0.5
          let offset = normalized * at(options.width ?? 0.015, context) + random.range(-0.001, 0.001)
          marks.push({
          blend: options.blend,
            position: { x: sampled.points[index].x + normal.x * offset, y: sampled.points[index].y + normal.y * offset },
            radius: at(options.size ?? 0.0008, context) * random.range(0.8, 1.2),
            softness: Math.max(0, at(options.softness ?? 1, context)),
            color: withAlpha(at(options.color ?? '#171713', context), at(options.opacity ?? 0.8, context)),
          })
        }
      }
      return marks
    },
  }
}

export function combineBrushes(...brushes: Brush[]): Brush {
  return { paint: (line, options) => brushes.flatMap((brush) => brush.paint(line, options)) }
}

export function stippleBrush(options: {
  size?: number | ((context: StippleContext) => number)
  color?: ColorValue | ((context: StippleContext) => ColorValue)
  opacity?: number | ((context: StippleContext) => number)
  softness?: number | ((context: StippleContext) => number)
  density?: number | ((context: StippleContext) => number)
  candidatesPerArea?: number
  /** `multiply` multiplies color components where marks overlap. */
  blend?: BlendMode
} = {}): Brush {
  return {
    paint(source, paintOptions = {}) {
      if (!source.ribbonWidth) throw new TypeError('stippleBrush requires a ribbon construction')
      let samples = Math.max(32, paintOptions.samples ?? 512)
      let sampled = sampleLine(source, samples)
      let averageWidth = sampled.progress.reduce((sum, context) => sum + Math.abs(at(source.ribbonWidth!, context)), 0) / samples
      let count = Math.max(1, Math.round(sampled.length * averageWidth * (options.candidatesPerArea ?? 1_000_000)))
      let seed = paintOptions.seed ?? 'stipple'
      let marks: PointMark[] = []
      let candidateSeed = hashSeed(`${seed}:candidate:`)
      let constantColor = typeof options.color === 'function' ? undefined : color(options.color ?? '#171713')
      let constantOpacity = typeof options.opacity === 'function' ? undefined : options.opacity ?? 1
      let constantSize = typeof options.size === 'function' ? undefined : options.size ?? 0.0005
      let constantDensity = typeof options.density === 'function' ? undefined : options.density ?? 1
      let constantSoftness = typeof options.softness === 'function' ? undefined : options.softness ?? 1
      let normals = sampled.points.map((_, index) => {
        let tangent = tangentAt(sampled.points, index)
        return { x: -tangent.y, y: tangent.x }
      })
      let path = progress()
      let context: StippleContext = { path, across: 0, instance: source.instance }
      for (let candidate = 0; candidate < count; candidate++) {
        let state = appendIntegerToHash(candidateSeed, candidate)
        let t = randomFloatFromState(state += 0x6d2b79f5)
        let lineIndex = Math.min(samples - 1, Math.floor(t * samples))
        let sampledPath = sampled.progress[lineIndex]
        path.t = t
        path.length = sampledPath.length
        path.totalLength = sampledPath.totalLength
        path.index = sampledPath.index
        path.count = sampledPath.count
        let across = randomFloatFromState(state += 0x6d2b79f5) - 0.5
        context.across = across
        let density = constantDensity ?? resolveStipple(options.density!, context)
        if (randomFloatFromState(state += 0x6d2b79f5) > Math.max(0, Math.min(1, density))) continue
        let normal = normals[lineIndex]
        let center = source.point(path)
        let width = at(source.ribbonWidth, path)
        marks.push({
          blend: options.blend,
          position: { x: center.x + normal.x * across * width, y: center.y + normal.y * across * width },
          radius: (constantSize ?? resolveStipple(options.size!, context)) * (0.78 + randomFloatFromState(state += 0x6d2b79f5) * 0.44),
          softness: Math.max(0, constantSoftness ?? resolveStipple(options.softness!, context)),
          color: constantColor
            ? { r: constantColor.r, g: constantColor.g, b: constantColor.b, a: constantColor.a * Math.max(0, Math.min(1, constantOpacity ?? resolveStipple(options.opacity!, context))) }
            : withAlpha(resolveStipple(options.color!, context), constantOpacity ?? resolveStipple(options.opacity!, context)),
        })
      }
      return marks
    },
  }
}

function resolveStipple<Value>(value: Value | ((context: StippleContext) => Value), context: StippleContext): Value {
  return typeof value === 'function' ? (value as (context: StippleContext) => Value)(context) : value
}

function tangentAt(points: Vec2[], index: number): Vec2 {
  let before = points[Math.max(0, index - 1)]
  let after = points[Math.min(points.length - 1, index + 1)]
  let x = after.x - before.x
  let y = after.y - before.y
  let length = Math.hypot(x, y) || 1
  return { x: x / length, y: y / length }
}

function gaussianRandom(first: number, second: number): number {
  return Math.sqrt(-2 * Math.log(Math.max(first, 1e-12))) * Math.cos(2 * Math.PI * second)
}
