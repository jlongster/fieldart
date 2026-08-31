export interface Vec2 { x: number; y: number }
export interface Rect { x: number; y: number; width: number; height: number }
export interface Rgba { r: number; g: number; b: number; a: number }
export interface Oklab { space: 'oklab'; l: number; a: number; b: number; alpha?: number }
export interface Oklch { space: 'oklch'; l: number; c: number; h: number; alpha?: number }
export type ColorValue = string | Rgba | Oklab | Oklch

export interface Element<Geometry, Attributes extends Record<string, unknown> = Record<string, unknown>> {
  id: string
  geometry: Geometry
  attributes: Attributes
}

export type Collection<Geometry, Attributes extends Record<string, unknown> = Record<string, unknown>> =
  ReadonlyArray<Element<Geometry, Attributes>>

export type ValueSource<ElementType, Value> = Value | ((element: ElementType, index: number) => Value)

/** `multiply` darkens like layered ink; `normal` is standard alpha-over. */
export type BlendMode = 'normal' | 'multiply'

export interface PointMark {
  position: Vec2
  radius: number
  softness: number
  color: Rgba
  blend?: BlendMode
}

export interface RectangleMark {
  bounds: Rect
  color: Rgba
  blend?: BlendMode
}

export interface PathMark {
  points: Vec2[]
  width: number
  color: Rgba
  closed?: boolean
  blend?: BlendMode
}

/**
 * A brush stroke: a centerline with per-point width and color, rendered on
 * the GPU with media qualities (dry-brush grain, wet-edge darkening).
 */
export interface StrokeMark {
  points: Vec2[]
  /** Per-point stroke width in world units. Same length as points. */
  widths: number[]
  /** Per-point color. Same length as points. */
  colors: Rgba[]
  /** 0..1 dry-brush breakup along the edges. */
  grain?: number
  /** 0..1 darkening toward the stroke edges, like wet media. */
  wetness?: number
  seed?: number
  blend?: BlendMode
}

/** A filled simple polygon. */
export interface PolygonMark {
  points: Vec2[]
  color: Rgba
  blend?: BlendMode
}

export interface Scene {
  width: number
  height: number
  background: Rgba
  points: PointMark[]
  rectangles: RectangleMark[]
  paths: PathMark[]
  strokes: StrokeMark[]
  polygons: PolygonMark[]
  effects: PostEffect[]
  camera: Camera
}

export interface Camera {
  center: Vec2
  scale: Vec2
}

export type PostEffect =
  | { kind: 'dither'; strength: number; scale: number }
  | { kind: 'chromatic-aberration'; amount: number; angle: number }
  | { kind: 'grain'; amount: number; scale: number; seed: number }
  | { kind: 'vignette'; amount: number; softness: number }
  | { kind: 'contrast'; amount: number }

/** Callable: `field(point)` and `field.sample(point)` are equivalent. */
export interface ScalarField {
  (point: Vec2): number
  sample(point: Vec2): number
}

/** Callable: `field(point)` and `field.sample(point)` are equivalent. */
export interface VectorField {
  (point: Vec2): Vec2
  sample(point: Vec2): Vec2
}
