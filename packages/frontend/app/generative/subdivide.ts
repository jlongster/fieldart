import { rectArea } from './geometry.ts'
import { randomFor } from './random.ts'
import type { Collection, Element, Rect } from './types.ts'

export interface SubdivisionAttributes extends Record<string, unknown> {
  depth: number
  parentId: string | null
  area: number
  splitDirection: 'horizontal' | 'vertical' | null
}

export function subdivideRectangle(
  root: Rect,
  options: {
    seed: string
    maxDepth: number
    shouldSplit?: (element: Element<Rect, SubdivisionAttributes>) => boolean
    splitRatio?: (element: Element<Rect, SubdivisionAttributes>, randomValue: number) => number
    splitDirection?: (element: Element<Rect, SubdivisionAttributes>, randomValue: number) => 'horizontal' | 'vertical'
    minimumWidth?: number
    minimumHeight?: number
  },
): Collection<Rect, SubdivisionAttributes> {
  let leaves: Array<Element<Rect, SubdivisionAttributes>> = []

  function divide(geometry: Rect, depth: number, id: string, parentId: string | null) {
    let source = randomFor(options.seed, id)
    let element: Element<Rect, SubdivisionAttributes> = {
      id,
      geometry,
      attributes: { depth, parentId, area: rectArea(geometry), splitDirection: null },
    }
    let canSplit =
      depth < options.maxDepth &&
      geometry.width >= (options.minimumWidth ?? 0.04) * 2 &&
      geometry.height >= (options.minimumHeight ?? 0.035) * 2 &&
      (options.shouldSplit?.(element) ?? true)
    if (!canSplit) {
      leaves.push(element)
      return
    }

    let direction = options.splitDirection?.(element, source.float()) ??
      (geometry.width / geometry.height > 1.2 ? 'vertical' : geometry.height / geometry.width > 1.2 ? 'horizontal' : source.boolean() ? 'vertical' : 'horizontal')
    let ratio = Math.min(0.85, Math.max(0.15, options.splitRatio?.(element, source.float()) ?? source.range(0.35, 0.65)))
    element.attributes.splitDirection = direction
    if (direction === 'vertical') {
      divide({ ...geometry, width: geometry.width * ratio }, depth + 1, `${id}.0`, id)
      divide({ x: geometry.x + geometry.width * ratio, y: geometry.y, width: geometry.width * (1 - ratio), height: geometry.height }, depth + 1, `${id}.1`, id)
    } else {
      divide({ ...geometry, height: geometry.height * ratio }, depth + 1, `${id}.0`, id)
      divide({ x: geometry.x, y: geometry.y + geometry.height * ratio, width: geometry.width, height: geometry.height * (1 - ratio) }, depth + 1, `${id}.1`, id)
    }
  }

  divide(root, 0, 'root', null)
  return leaves
}
