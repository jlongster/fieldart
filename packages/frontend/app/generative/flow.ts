import { poissonDisc } from './noise.ts'
import type { ParametricLine } from './lines.ts'
import type { Rect, Vec2, VectorField } from './types.ts'

export interface StreamlineOptions {
  /** Explicit seed points, or a count placed by blue-noise inside bounds. */
  seeds?: Vec2[] | number
  /** Region to seed and confine lines. Default centered unit square. */
  bounds?: Rect
  /** Integration step in world units. Default 0.004. */
  step?: number
  /** Maximum steps per line. Default 200. */
  maxSteps?: number
  /** Trace both directions from each seed. Default true. */
  bidirectional?: boolean
  seed?: string
}

/**
 * Trace streamlines through a vector field. Returns parametric lines that
 * plug directly into stroke() or any brush.
 */
export function streamlines(field: VectorField, options: StreamlineOptions = {}): ParametricLine[] {
  let bounds = options.bounds ?? { x: -0.5, y: -0.5, width: 1, height: 1 }
  let step = options.step ?? 0.004
  let maxSteps = Math.max(2, Math.round(options.maxSteps ?? 200))
  let bidirectional = options.bidirectional ?? true
  let seeds = Array.isArray(options.seeds)
    ? options.seeds
    : seedPoints(options.seed ?? 'streamlines', bounds, typeof options.seeds === 'number' ? options.seeds : 80)
  let lines: ParametricLine[] = []
  for (let seed of seeds) {
    let forward = trace(field, seed, bounds, step, maxSteps, 1)
    let backward = bidirectional ? trace(field, seed, bounds, step, maxSteps, -1) : []
    let points = [...backward.reverse(), seed, ...forward]
    if (points.length >= 2) lines.push(polylineLine(points))
  }
  return lines
}

/** A parametric line that follows explicit points at constant speed. */
export function polylineLine(points: Vec2[]): ParametricLine {
  if (points.length < 2) throw new Error('polylineLine requires at least two points')
  let lengths: number[] = [0]
  let total = 0
  for (let index = 1; index < points.length; index++) {
    total += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y)
    lengths.push(total)
  }
  return {
    point(context) {
      let target = Math.min(1, Math.max(0, context.t)) * total
      let index = 1
      while (index < lengths.length - 1 && lengths[index] < target) index++
      let segment = lengths[index] - lengths[index - 1]
      let amount = segment > 0 ? (target - lengths[index - 1]) / segment : 0
      let from = points[index - 1]
      let to = points[index]
      return { x: from.x + (to.x - from.x) * amount, y: from.y + (to.y - from.y) * amount }
    },
  }
}

function seedPoints(seed: string, bounds: Rect, count: number): Vec2[] {
  // Poisson radius chosen so the disc yields roughly the requested count.
  let radius = Math.sqrt((bounds.width * bounds.height) / Math.max(1, count)) * 0.72
  let points = poissonDisc(seed, bounds, radius)
  return points.slice(0, Math.max(1, count))
}

function trace(field: VectorField, start: Vec2, bounds: Rect, step: number, maxSteps: number, direction: 1 | -1): Vec2[] {
  let points: Vec2[] = []
  let current = { ...start }
  for (let index = 0; index < maxSteps; index++) {
    // Midpoint (RK2) integration keeps curves smooth at coarse steps.
    let velocity = field.sample(current)
    let speed = Math.hypot(velocity.x, velocity.y)
    if (speed < 1e-6) break
    let half = {
      x: current.x + (velocity.x / speed) * step * 0.5 * direction,
      y: current.y + (velocity.y / speed) * step * 0.5 * direction,
    }
    let midVelocity = field.sample(half)
    let midSpeed = Math.hypot(midVelocity.x, midVelocity.y)
    if (midSpeed < 1e-6) break
    current = {
      x: current.x + (midVelocity.x / midSpeed) * step * direction,
      y: current.y + (midVelocity.y / midSpeed) * step * direction,
    }
    if (current.x < bounds.x || current.y < bounds.y || current.x > bounds.x + bounds.width || current.y > bounds.y + bounds.height) break
    points.push({ ...current })
  }
  return points
}
