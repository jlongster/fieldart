import type { ParametricLine } from './lines.ts'
import type { Vec2 } from './types.ts'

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

