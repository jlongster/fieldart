/**
 * The artwork-facing surface of the generative API. Artworks are built from
 * geometric shapes repeated by rules: construct shapes, repeat them with
 * layouts or along guides, then render them with fills, strokes, or brushes.
 *
 * This module is the source of the generated API definition shown to models;
 * keep it small and keep every export documented at its declaration.
 */

// Core scene and value types.
export type {
  Vec2,
  Rect,
  Rgba,
  Oklab,
  Oklch,
  ColorValue,
  BlendMode,
  Scene,
  PointMark,
  RectangleMark,
  PathMark,
  StrokeMark,
  PolygonMark,
  Camera,
} from './types.ts'

// Deterministic randomness.
export { random, randomFor, type RandomSource } from './random.ts'

// Small math helpers.
export { clamp, lerp, remap, smoothstep } from './math.ts'

// Color: OKLCH-first construction, mixing, and palettes.
export { color, oklch, withAlpha, mixColor, ramp, weightedPalette, palette } from './color.ts'

// Geometry primitives.
export { point, rectangle } from './geometry.ts'

// One organic variation source.
export { noise, type NoiseOptions } from './noise.ts'
export type { ScalarField } from './types.ts'

// Shapes: parametric outlines, open or closed.
export {
  line,
  circle,
  spiral,
  zigzag,
  wave,
  box,
  square,
  ngon,
  star,
  lissajous,
  closedPolyline,
  combineLines,
  ribbon,
  transformLine,
  sampleLine,
  repeatInstances,
  repeatAlong,
  type ParametricLine,
  type ConstructionInstance,
  type InstanceTransform,
  type SampledLine,
} from './lines.ts'

// Layouts: repetition rules that produce cells to place shapes at.
export { grid, scatter, partition, place, type LayoutCell } from './layout.ts'

// Rendering shapes: crisp fills, stroked outlines, textured brushes.
export { fill, fills, polygon, stroke, strokes, taper, type PolygonStyle, type StrokeStyle } from './strokes.ts'
export {
  roundBrush,
  sprayBrush,
  bristleBrush,
  stippleBrush,
  combineBrushes,
  type Brush,
} from './brushes.ts'

// Signal progress: any numeric or color property may be (progress) => value.
export type { Progress, Signal, NumberSignal, Vec2Signal, ColorSignal } from './signals.ts'

// Scenes and composition.
export { scene, composeScene, frame } from './scene.ts'
export { art } from './art.ts'

export {
  defineArtwork,
  FIELDNOTE_ART_API_VERSION,
  type ArtworkDefinition,
  type ArtworkFrame,
  type ArtworkInstance,
} from '../runtime/artwork.ts'
