import { randomFor } from './random.ts'
import type { Element, Rect, ScalarField, Vec2 } from './types.ts'

export interface SampledPointAttributes extends Record<string, unknown> {
  sourceId: string
  fieldValue: number
  sampleIndex: number
}

export function samplePointsInRects<Attributes extends Record<string, unknown>>(
  rectangles: ReadonlyArray<Element<Rect, Attributes>>,
  options: {
    seed: string
    candidatesPerArea: number
    field: (rectangle: Element<Rect, Attributes>) => ScalarField
    acceptance?: (fieldValue: number) => number
  },
): Array<Element<Vec2, SampledPointAttributes>> {
  let output: Array<Element<Vec2, SampledPointAttributes>> = []
  for (let rectangle of rectangles) {
    let source = randomFor(options.seed, rectangle.id, 'samples')
    let count = Math.max(1, Math.round(rectangle.geometry.width * rectangle.geometry.height * options.candidatesPerArea))
    let field = options.field(rectangle)
    for (let index = 0; index < count; index++) {
      let position = {
        x: rectangle.geometry.x + source.float() * rectangle.geometry.width,
        y: rectangle.geometry.y + source.float() * rectangle.geometry.height,
      }
      let value = field.sample(position)
      let accepted = source.float() <= (options.acceptance?.(value) ?? value)
      source.float()
      if (!accepted) continue
      output.push({
        id: `${rectangle.id}:point:${index}`,
        geometry: position,
        attributes: { sourceId: rectangle.id, fieldValue: value, sampleIndex: index },
      })
    }
  }
  return output
}
