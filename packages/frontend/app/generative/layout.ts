import { rectangle } from './geometry.ts'
import { transformLine, type ParametricLine } from './lines.ts'
import { poissonDisc } from './noise.ts'
import { randomFor, type RandomSource } from './random.ts'
import { subdivideRectangle } from './subdivide.ts'
import type { Rect, Vec2 } from './types.ts'

/**
 * One position produced by a layout. Cells carry enough context to vary each
 * placed shape: normalized t across the layout, row and column for grids, the
 * cell's own extent, and a per-cell seeded random stream.
 */
export interface LayoutCell {
  position: Vec2
  index: number
  count: number
  /** Normalized 0..1 position in the layout order. */
  t: number
  row: number
  column: number
  /** The cell's extent, useful for sizing shapes to fit. */
  width: number
  height: number
  random: RandomSource
}

const defaultBounds = rectangle(-0.5, -0.5, 1, 1)

/** Rows × columns of evenly spaced cells covering the bounds. */
export function grid(options: { columns: number; rows?: number; bounds?: Rect; seed?: string }): LayoutCell[] {
  let columns = Math.max(1, Math.round(options.columns))
  let rows = Math.max(1, Math.round(options.rows ?? columns))
  let bounds = options.bounds ?? defaultBounds
  let width = bounds.width / columns
  let height = bounds.height / rows
  let count = columns * rows
  return Array.from({ length: count }, (_, index) => {
    let column = index % columns
    let row = Math.floor(index / columns)
    return {
      position: { x: bounds.x + (column + 0.5) * width, y: bounds.y + (row + 0.5) * height },
      index,
      count,
      t: count === 1 ? 0.5 : index / (count - 1),
      row,
      column,
      width,
      height,
      random: randomFor(options.seed ?? 'grid', index),
    }
  })
}

/** Organically even blue-noise cells: no two closer than minimumDistance. */
export function scatter(options: { seed: string; minimumDistance?: number; count?: number; bounds?: Rect }): LayoutCell[] {
  let bounds = options.bounds ?? defaultBounds
  let distance = options.minimumDistance ?? 0.1
  let positions = poissonDisc(options.seed, bounds, distance)
  if (options.count !== undefined) positions = positions.slice(0, Math.max(0, Math.round(options.count)))
  let count = positions.length
  return positions.map((position, index) => ({
    position,
    index,
    count,
    t: count <= 1 ? 0.5 : index / (count - 1),
    row: 0,
    column: 0,
    width: distance,
    height: distance,
    random: randomFor(options.seed, 'cell', index),
  }))
}

/** Recursive rectangle partition: unequal cells, Mondrian-like. Gap insets every cell. */
export function partition(options: {
  seed: string
  depth?: number
  splitChance?: number
  bounds?: Rect
  gap?: number
  minimumSize?: number
}): LayoutCell[] {
  let bounds = options.bounds ?? defaultBounds
  let minimum = options.minimumSize ?? 0.02
  let gap = options.gap ?? 0
  let regions = subdivideRectangle(bounds, {
    seed: options.seed,
    maxDepth: Math.max(1, Math.round(options.depth ?? 4)),
    shouldSplit: (element) =>
      element.attributes.depth === 0 || randomFor(options.seed, element.id, 'split').boolean(options.splitChance ?? 0.8),
    minimumWidth: minimum,
    minimumHeight: minimum,
  })
  let count = regions.length
  return regions.map((element, index) => {
    let rect = element.geometry
    return {
      position: { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
      index,
      count,
      t: count <= 1 ? 0.5 : index / (count - 1),
      row: 0,
      column: 0,
      width: Math.max(0, rect.width - gap),
      height: Math.max(0, rect.height - gap),
      random: randomFor(options.seed, element.id),
    }
  })
}

/**
 * Stamp one shape at every cell. Scale and rotate are constants or functions
 * of the cell, which is where per-instance variation lives. Accepts the shape
 * and cells in either order.
 */
export function place(
  first: ParametricLine | LayoutCell[],
  second: LayoutCell[] | ParametricLine,
  options: { scale?: number | ((cell: LayoutCell) => number); rotate?: number | ((cell: LayoutCell) => number) } = {},
): ParametricLine[] {
  let shape = (Array.isArray(first) ? second : first) as ParametricLine
  let cells = (Array.isArray(first) ? first : second) as LayoutCell[]
  return cells.map((cell) => {
    let placed = transformLine(shape, {
      translate: cell.position,
      scale: typeof options.scale === 'function' ? options.scale(cell) : options.scale ?? 1,
      rotate: typeof options.rotate === 'function' ? options.rotate(cell) : options.rotate ?? 0,
    })
    placed.instance = { index: cell.index, count: cell.count, t: cell.t, attributes: { cell } }
    return placed
  })
}
