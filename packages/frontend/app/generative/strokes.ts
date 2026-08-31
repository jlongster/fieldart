import { color, withAlpha } from './color.ts'
import { hashSeed } from './random.ts'
import { sampleLine, type ParametricLine } from './lines.ts'
import { at, type ColorSignal, type NumberSignal, type Progress } from './signals.ts'
import type { BlendMode, ColorValue, PolygonMark, StrokeMark, Vec2 } from './types.ts'

export interface StrokeStyle {
  /** Stroke width in world units; may vary along the stroke. Default 0.01. */
  width?: NumberSignal
  color?: ColorSignal
  opacity?: NumberSignal
  /** 0..1 breakup along the edges. */
  grain?: number
  /** 0..1 darkening toward the edges. */
  wetness?: number
  blend?: BlendMode
}

/** Paint one parametric line as a GPU brush stroke. */
export function stroke(line: ParametricLine, style: StrokeStyle = {}, options: { samples?: number; seed?: string } = {}): StrokeMark {
  let sampled = sampleLine(line, options.samples ?? 128)
  let widths: number[] = []
  let colors: StrokeMark['colors'] = []
  for (let index = 0; index < sampled.points.length; index++) {
    let context = sampled.progress[index]
    widths.push(Math.max(0, at(style.width ?? 0.01, context)))
    colors.push(withAlpha(at(style.color ?? '#171713', context), at(style.opacity ?? 1, context)))
  }
  return {
    points: sampled.points,
    widths,
    colors,
    grain: style.grain,
    wetness: style.wetness,
    seed: hashSeed(options.seed ?? 'stroke') % 1024,
    blend: style.blend,
  }
}

/** Paint many parametric lines with one style. */
export function strokes(lines: ParametricLine[], style: StrokeStyle = {}, options: { samples?: number; seed?: string } = {}): StrokeMark[] {
  return lines.map((line, index) => stroke(line, style, { samples: options.samples, seed: `${options.seed ?? 'strokes'}:${index}` }))
}

/**
 * Wrap a width signal with smooth tapering toward both ends.
 * `amount` 0 is no taper, 1 is a full point at ends.
 */
export function taper(width: NumberSignal, amount = 0.6): (context: Progress) => number {
  return (context) => {
    let base = at(width, context)
    let envelope = Math.pow(Math.sin(Math.min(1, Math.max(0, context.t)) * Math.PI), Math.max(0, amount) * 1.5 + 0.001)
    return base * ((1 - amount) + amount * envelope)
  }
}

export interface PolygonStyle {
  color?: ColorValue
  opacity?: number
  blend?: BlendMode
}

/** Fill a closed shape as a crisp flat polygon. */
export function fill(line: ParametricLine, style: PolygonStyle = {}, options: { samples?: number } = {}): PolygonMark {
  let sampled = sampleLine(line, options.samples ?? 96)
  // The final sample closes the loop; the polygon closes itself.
  return polygon(sampled.points.slice(0, -1), style)
}

/** Fill many closed shapes with one style. */
export function fills(lines: ParametricLine[], style: PolygonStyle = {}, options: { samples?: number } = {}): PolygonMark[] {
  return lines.map((line) => fill(line, style, options))
}

/** A filled simple polygon from explicit points. */
export function polygon(points: Vec2[], style: PolygonStyle = {}): PolygonMark {
  return {
    points: points.map((point) => ({ ...point })),
    color: withAlpha(color(style.color ?? '#171713'), style.opacity ?? 1),
    blend: style.blend,
  }
}

/** A filled regular polygon. */
export function regularPolygon(sides: number, radius: number, style: PolygonStyle & { center?: Vec2; rotate?: number } = {}): PolygonMark {
  let center = style.center ?? { x: 0, y: 0 }
  let count = Math.max(3, Math.round(sides))
  let points: Vec2[] = []
  for (let index = 0; index < count; index++) {
    let angle = (index / count) * Math.PI * 2 + (style.rotate ?? 0)
    points.push({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius })
  }
  return polygon(points, style)
}

/**
 * A closed polygon: a circle whose radius wobbles deterministically.
 * `wobble` 0 is a circle; 0.5 is strongly irregular.
 */
export function blob(
  seed: string,
  options: { center?: Vec2; radius?: number; wobble?: number; lobes?: number; vertices?: number } = {},
  style: PolygonStyle = {},
): PolygonMark {
  let center = options.center ?? { x: 0, y: 0 }
  let radius = options.radius ?? 0.2
  let wobble = options.wobble ?? 0.25
  let lobes = Math.max(1, Math.round(options.lobes ?? 3))
  let vertices = Math.max(12, Math.round(options.vertices ?? 96))
  let base = hashSeed(seed)
  // Deterministic per-lobe phases and weights derived from the seed.
  let phases: number[] = []
  let weights: number[] = []
  let state = base
  for (let lobe = 0; lobe < lobes; lobe++) {
    state = (state * 1664525 + 1013904223) >>> 0
    phases.push((state / 4294967296) * Math.PI * 2)
    state = (state * 1664525 + 1013904223) >>> 0
    weights.push(0.5 + (state / 4294967296) * 0.5)
  }
  let points: Vec2[] = []
  for (let index = 0; index < vertices; index++) {
    let angle = (index / vertices) * Math.PI * 2
    let displacement = 0
    for (let lobe = 0; lobe < lobes; lobe++) {
      displacement += Math.sin(angle * (lobe + 2) + phases[lobe]) * weights[lobe]
    }
    let r = radius * (1 + (displacement / lobes) * wobble)
    points.push({ x: center.x + Math.cos(angle) * r, y: center.y + Math.sin(angle) * r })
  }
  return polygon(points, style)
}
