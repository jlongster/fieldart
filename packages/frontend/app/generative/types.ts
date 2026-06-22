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

export interface PointMark {
  position: Vec2
  radius: number
  softness: number
  color: Rgba
}

export interface RectangleMark {
  bounds: Rect
  color: Rgba
}

export interface PathMark {
  points: Vec2[]
  width: number
  color: Rgba
  closed?: boolean
}

export interface Scene {
  width: number
  height: number
  background: Rgba
  points: PointMark[]
  rectangles: RectangleMark[]
  paths: PathMark[]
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

export interface ScalarField {
  sample(point: Vec2): number
}

export interface VectorField {
  sample(point: Vec2): Vec2
}
