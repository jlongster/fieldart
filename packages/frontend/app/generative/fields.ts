import { gaussian } from './math.ts'
import type { ScalarField, Vec2, VectorField } from './types.ts'

export function scalarField(sample: (point: Vec2) => number): ScalarField {
  return Object.assign((point: Vec2) => sample(point), { sample })
}
export function constantField(value: number): ScalarField { return scalarField(() => value) }
export function gaussianField(options: { center: Vec2; spread: Vec2; amplitude?: number }): ScalarField {
  return scalarField((point) =>
    (options.amplitude ?? 1) *
    gaussian(point.x, options.center.x, options.spread.x) *
    gaussian(point.y, options.center.y, options.spread.y),
  )
}
export function radialField(center: Vec2, radius: number): ScalarField {
  return scalarField((point) => Math.max(0, 1 - Math.hypot(point.x - center.x, point.y - center.y) / radius))
}
export function mapField(field: ScalarField, transform: (value: number, point: Vec2) => number): ScalarField {
  return scalarField((point) => transform(field.sample(point), point))
}
export function combineFields(first: ScalarField, second: ScalarField, combine: (a: number, b: number) => number): ScalarField {
  return scalarField((point) => combine(first.sample(point), second.sample(point)))
}
export function vectorField(sample: (point: Vec2) => Vec2): VectorField {
  return Object.assign((point: Vec2) => sample(point), { sample })
}
