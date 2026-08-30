import { color } from './color.ts'
import { resolveValue } from './collections.ts'
import type { Collection, ColorValue, PathMark, PointMark, PolygonMark, Rect, RectangleMark, Scene, StrokeMark, ValueSource, Vec2 } from './types.ts'

export function scene(options: { width?: number; height?: number; background?: ColorValue } = {}): Scene {
  return {
    width: options.width ?? 1,
    height: options.height ?? 1,
    background: color(options.background ?? '#ffffff'),
    points: [],
    rectangles: [],
    paths: [],
    strokes: [],
    polygons: [],
    effects: [],
    camera: { center: { x: 0, y: 0 }, scale: { x: 1, y: 1 } },
  }
}

export function pointLayer<Attributes extends Record<string, unknown>>(
  points: Collection<Vec2, Attributes>,
  style: { radius: ValueSource<(typeof points)[number], number>; color: ValueSource<(typeof points)[number], ColorValue> },
): PointMark[] {
  return points.map((element, index) => ({ position: element.geometry, radius: resolveValue(style.radius, element, index), softness: 1, color: color(resolveValue(style.color, element, index)) }))
}

export function rectangleLayer<Attributes extends Record<string, unknown>>(
  rectangles: Collection<Rect, Attributes>,
  style: { color: ValueSource<(typeof rectangles)[number], ColorValue> },
): RectangleMark[] {
  return rectangles.map((element, index) => ({ bounds: element.geometry, color: color(resolveValue(style.color, element, index)) }))
}

export function pathLayer(paths: PathMark[]): PathMark[] { return paths.map((path) => ({ ...path, points: path.points.map((point) => ({ ...point })) })) }

export function composeScene(
  base: Scene,
  layers: Array<{ points?: PointMark[]; rectangles?: RectangleMark[]; paths?: PathMark[]; strokes?: StrokeMark[]; polygons?: PolygonMark[] }>,
): Scene {
  return {
    ...base,
    points: layers.flatMap((layer) => layer.points ?? []),
    rectangles: layers.flatMap((layer) => layer.rectangles ?? []),
    paths: layers.flatMap((layer) => layer.paths ?? []),
    strokes: layers.flatMap((layer) => layer.strokes ?? []),
    polygons: layers.flatMap((layer) => layer.polygons ?? []),
    effects: base.effects,
    camera: base.camera,
  }
}

export function frame(
  source: Scene,
  options: { center?: Vec2; scale?: number | Vec2 },
): Scene {
  let scale = typeof options.scale === 'number'
    ? { x: options.scale, y: options.scale }
    : options.scale ?? source.camera.scale
  return {
    ...source,
    camera: {
      center: options.center ?? source.camera.center,
      scale,
    },
  }
}
