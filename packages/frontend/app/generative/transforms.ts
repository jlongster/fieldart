import { insetRect, rotatePoint, scaleRect, translatePoint } from './geometry.ts'
import { mapGeometry, resolveValue } from './collections.ts'
import type { Collection, Rect, ValueSource, Vec2 } from './types.ts'

export function inset<Attributes extends Record<string, unknown>>(
  rectangles: Collection<Rect, Attributes>,
  amount: ValueSource<(typeof rectangles)[number], number>,
): Collection<Rect, Attributes> {
  return mapGeometry(rectangles, (geometry, element, index) => insetRect(geometry, resolveValue(amount, element, index)))
}

export function scaleRects<Attributes extends Record<string, unknown>>(
  rectangles: Collection<Rect, Attributes>,
  amount: ValueSource<(typeof rectangles)[number], number>,
): Collection<Rect, Attributes> {
  return mapGeometry(rectangles, (geometry, element, index) => scaleRect(geometry, resolveValue(amount, element, index)))
}

export function translatePoints<Attributes extends Record<string, unknown>>(
  points: Collection<Vec2, Attributes>,
  offset: ValueSource<(typeof points)[number], Vec2>,
): Collection<Vec2, Attributes> {
  return mapGeometry(points, (geometry, element, index) => translatePoint(geometry, resolveValue(offset, element, index)))
}

export function rotatePoints<Attributes extends Record<string, unknown>>(
  points: Collection<Vec2, Attributes>,
  angle: ValueSource<(typeof points)[number], number>,
  origin: ValueSource<(typeof points)[number], Vec2> = { x: 0.5, y: 0.5 },
): Collection<Vec2, Attributes> {
  return mapGeometry(points, (geometry, element, index) =>
    rotatePoint(geometry, resolveValue(angle, element, index), resolveValue(origin, element, index)),
  )
}
