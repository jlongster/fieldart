// Generated from app/generative/public.ts. Do not edit.

export interface Vec2 {
	x: number;
	y: number;
}
export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}
export interface Rgba {
	r: number;
	g: number;
	b: number;
	a: number;
}
export interface Oklab {
	space: "oklab";
	l: number;
	a: number;
	b: number;
	alpha?: number;
}
export interface Oklch {
	space: "oklch";
	l: number;
	c: number;
	h: number;
	alpha?: number;
}
export type ColorValue = string | Rgba | Oklab | Oklch;
interface Element$1<Geometry, Attributes extends Record<string, unknown> = Record<string, unknown>> {
	id: string;
	geometry: Geometry;
	attributes: Attributes;
}
export type Collection<Geometry, Attributes extends Record<string, unknown> = Record<string, unknown>> = ReadonlyArray<Element$1<Geometry, Attributes>>;
export type ValueSource<ElementType, Value> = Value | ((element: ElementType, index: number) => Value);
/** `multiply` darkens like layered ink; `normal` is standard alpha-over. */
export type BlendMode = "normal" | "multiply";
export interface PointMark {
	position: Vec2;
	radius: number;
	softness: number;
	color: Rgba;
	blend?: BlendMode;
}
export interface RectangleMark {
	bounds: Rect;
	color: Rgba;
	blend?: BlendMode;
}
export interface PathMark {
	points: Vec2[];
	width: number;
	color: Rgba;
	closed?: boolean;
	blend?: BlendMode;
}
/**
 * A brush stroke: a centerline with per-point width and color, rendered on
 * the GPU with media qualities (dry-brush grain, wet-edge darkening).
 */
export interface StrokeMark {
	points: Vec2[];
	/** Per-point stroke width in world units. Same length as points. */
	widths: number[];
	/** Per-point color. Same length as points. */
	colors: Rgba[];
	/** 0..1 dry-brush breakup along the edges. */
	grain?: number;
	/** 0..1 darkening toward the stroke edges, like wet media. */
	wetness?: number;
	seed?: number;
	blend?: BlendMode;
}
/** A filled simple polygon. */
export interface PolygonMark {
	points: Vec2[];
	color: Rgba;
	blend?: BlendMode;
}
export interface Scene {
	width: number;
	height: number;
	background: Rgba;
	points: PointMark[];
	rectangles: RectangleMark[];
	paths: PathMark[];
	strokes: StrokeMark[];
	polygons: PolygonMark[];
	effects: PostEffect[];
	camera: Camera;
}
export interface Camera {
	center: Vec2;
	scale: Vec2;
}
export type PostEffect = {
	kind: "dither";
	strength: number;
	scale: number;
} | {
	kind: "chromatic-aberration";
	amount: number;
	angle: number;
} | {
	kind: "grain";
	amount: number;
	scale: number;
	seed: number;
} | {
	kind: "vignette";
	amount: number;
	softness: number;
} | {
	kind: "contrast";
	amount: number;
};
/** Callable: `field(point)` and `field.sample(point)` are equivalent. */
export interface ScalarField {
	(point: Vec2): number;
	sample(point: Vec2): number;
}
/** Callable: `field(point)` and `field.sample(point)` are equivalent. */
export interface VectorField {
	(point: Vec2): Vec2;
	sample(point: Vec2): Vec2;
}
export interface RandomSource {
	float(): number;
	range(minimum: number, maximum: number): number;
	integer(minimum: number, maximum: number): number;
	boolean(probability?: number): boolean;
	pick<Value>(values: readonly Value[]): Value;
	fork(namespace: string | number): RandomSource;
}
export declare function hashSeed(seed: string): number;
export declare function appendIntegerToHash(hash: number, value: number): number;
export declare function randomFloatFromState(state: number): number;
export declare function random(seed: string): RandomSource;
export declare function randomFor(seed: string, ...address: Array<string | number>): RandomSource;
export declare function clamp(value: number, minimum?: number, maximum?: number): number;
export declare function lerp(start: number, end: number, amount: number): number;
export declare function inverseLerp(start: number, end: number, value: number): number;
export declare function remap(value: number, source: [
	number,
	number
], target: [
	number,
	number
], shouldClamp?: boolean): number;
export declare function smoothstep(edge0: number, edge1: number, value: number): number;
export declare function gaussian(value: number, mean?: number, standardDeviation?: number): number;
export declare function exponentialCoverage(intensity: number, fieldStrength: number): number;
export declare function oklab(l: number, a: number, b: number, alpha?: number): Oklab;
export declare function oklch(l: number, c: number, h: number, alpha?: number): Oklch;
export declare function color(value: ColorValue): Rgba;
export declare function parseColor(value: string): Rgba | Oklab | Oklch;
export declare function isColor(value: unknown): value is string;
export declare function isInSrgbGamut(value: ColorValue): boolean;
export declare function toOklab(value: ColorValue): Oklab;
export declare function toOklch(value: ColorValue): Oklch;
export declare function withAlpha(value: ColorValue, alpha: number): Rgba;
export declare function mixColor(first: ColorValue, second: ColorValue, amount: number): Rgba;
export declare function mixOklch(first: ColorValue, second: ColorValue, amount: number): Rgba;
/**
 * Continuous multi-stop color ramp interpolated in OKLCH. `ramp(stops)(t)`
 * returns the color at normalized position t in [0, 1].
 */
export declare function ramp(stops: ColorValue[]): (amount: number) => Rgba;
/**
 * Weighted color chooser: `weightedPalette([[ink, 3], [accent, 1]])(random.float())`
 * picks ink three times as often as accent.
 */
export declare function weightedPalette(entries: Array<[
	ColorValue,
	number
]>): (amount: number) => Rgba;
export declare function palette(values: ColorValue[]): Rgba[];
export declare function samplePalette(values: readonly Rgba[], amount: number): Rgba;
export declare const point: (x: number, y: number) => Vec2;
export declare const rectangle: (x: number, y: number, width: number, height: number) => Rect;
export declare const rectArea: (rect: Rect) => number;
export declare const rectCenter: (rect: Rect) => Vec2;
export declare function insetRect(rect: Rect, amount: number): Rect;
export declare function scaleRect(rect: Rect, amount: number, origin?: Vec2): Rect;
export declare function translatePoint(value: Vec2, offset: Vec2): Vec2;
export declare function rotatePoint(value: Vec2, angle: number, origin?: Vec2): Vec2;
export declare function elements<Geometry, Attributes extends Record<string, unknown>>(values: ReadonlyArray<{
	id: string;
	geometry: Geometry;
	attributes: Attributes;
}>): Collection<Geometry, Attributes>;
export declare function mapElements<Geometry, Attributes extends Record<string, unknown>, NextGeometry, NextAttributes extends Record<string, unknown>>(collection: Collection<Geometry, Attributes>, transform: (element: Element$1<Geometry, Attributes>, index: number) => Element$1<NextGeometry, NextAttributes>): Collection<NextGeometry, NextAttributes>;
export declare function mapGeometry<Geometry, Attributes extends Record<string, unknown>>(collection: Collection<Geometry, Attributes>, transform: (geometry: Geometry, element: Element$1<Geometry, Attributes>, index: number) => Geometry): Collection<Geometry, Attributes>;
export declare function mapAttributes<Geometry, Attributes extends Record<string, unknown>, Extra extends Record<string, unknown>>(collection: Collection<Geometry, Attributes>, transform: (element: Element$1<Geometry, Attributes>, index: number) => Extra): Collection<Geometry, Attributes & Extra>;
export declare function filterElements<Geometry, Attributes extends Record<string, unknown>>(collection: Collection<Geometry, Attributes>, predicate: (element: Element$1<Geometry, Attributes>, index: number) => boolean): Collection<Geometry, Attributes>;
export declare function sortElements<Geometry, Attributes extends Record<string, unknown>>(collection: Collection<Geometry, Attributes>, compare: (first: Element$1<Geometry, Attributes>, second: Element$1<Geometry, Attributes>) => number): Collection<Geometry, Attributes>;
export declare function combine<Geometry, Attributes extends Record<string, unknown>>(...collections: Array<Collection<Geometry, Attributes>>): Collection<Geometry, Attributes>;
export declare function resolveValue<ElementType, Value>(source: ValueSource<ElementType, Value>, element: ElementType, index: number): Value;
export declare function scalarField(sample: (point: Vec2) => number): ScalarField;
export declare function constantField(value: number): ScalarField;
export declare function gaussianField(options: {
	center: Vec2;
	spread: Vec2;
	amplitude?: number;
}): ScalarField;
export declare function radialField(center: Vec2, radius: number): ScalarField;
export declare function mapField(field: ScalarField, transform: (value: number, point: Vec2) => number): ScalarField;
export declare function combineFields(first: ScalarField, second: ScalarField, combine: (a: number, b: number) => number): ScalarField;
export declare function vectorField(sample: (point: Vec2) => Vec2): VectorField;
export interface NoiseOptions {
	/** Feature frequency: how many noise cells span one world unit. Default 4. */
	frequency?: number;
	offset?: Vec2;
}
export interface FbmOptions extends NoiseOptions {
	/** Number of octaves. Default 4. */
	octaves?: number;
	/** Amplitude falloff per octave. Default 0.5. */
	gain?: number;
	/** Frequency growth per octave. Default 2. */
	lacunarity?: number;
}
/**
 * Deterministic 2D gradient noise seeded by string. Values are in [-1, 1],
 * continuous, and identical for identical seeds on every platform.
 */
export declare function noise(seed: string, options?: NoiseOptions): ScalarField;
/** Fractal Brownian motion: layered gradient noise. Values stay within [-1, 1]. */
export declare function fbm(seed: string, options?: FbmOptions): ScalarField;
/** Two decorrelated noise channels as a vector field with components in [-1, 1]. */
export declare function noiseVector(seed: string, options?: NoiseOptions): VectorField;
/**
 * Divergence-free flow from a scalar field (rotated gradient). Streamlines of
 * a curl field neither converge nor collide, which reads as natural flow.
 */
export declare function curl(field: ScalarField, epsilon?: number): VectorField;
/**
 * Deterministic blue-noise point set (Bridson Poisson-disc): no two points
 * closer than radius, organically even coverage.
 */
export declare function poissonDisc(seed: string, bounds: Rect, radius: number, tries?: number): Vec2[];
export interface Progress {
	/** Normalized progress along the current line. */
	t: number;
	/** Distance from the start in normalized document units. */
	length: number;
	/** Total line length in normalized document units. */
	totalLength: number;
	/** Index when evaluating a repeated shape or brush stamp. */
	index: number;
	/** Number of repeated shapes or brush stamps. */
	count: number;
}
export type Signal<Value> = Value | ((progress: Progress) => Value);
export type NumberSignal = Signal<number>;
export type Vec2Signal = Signal<Vec2>;
export type ColorSignal = Signal<ColorValue>;
export declare const progress: (t?: number, overrides?: Partial<Progress>) => Progress;
export declare function at<Value>(signal: Signal<Value>, context: Progress): Value;
export declare const signal: <Value>(value: Signal<Value>) => Signal<Value>;
export declare const mapSignal: <Input, Output>(source: Signal<Input>, map: (value: Input, progress: Progress) => Output) => Signal<Output>;
export declare const add: (...values: NumberSignal[]) => NumberSignal;
export declare const multiply: (...values: NumberSignal[]) => NumberSignal;
export declare const oscillate: (frequency?: NumberSignal, amplitude?: NumberSignal, phase?: NumberSignal) => NumberSignal;
export interface ParametricLine {
	point(context: Progress): Vec2;
	ribbonWidth?: NumberSignal;
	instance?: ConstructionInstance;
}
export interface ConstructionInstance<Attributes extends Record<string, unknown> = Record<string, unknown>> {
	index: number;
	count: number;
	t: number;
	attributes: Attributes;
}
export interface InstanceTransform {
	translate?: Vec2;
	scale?: number | Vec2;
	rotate?: number;
}
export interface SampledLine {
	points: Vec2[];
	progress: Progress[];
	length: number;
}
export interface LineModifier {
	line: ParametricLine;
	weight?: NumberSignal;
	size?: NumberSignal;
}
/** Straight line between two points. Does not accept another ParametricLine or an options object. */
export declare const line: (from?: Vec2Signal, to?: Vec2Signal) => ParametricLine;
/** Circular arc around the origin. `turns` above 1 wraps multiple times; below 1 draws a partial arc. */
export declare const circle: (radius?: NumberSignal, turns?: NumberSignal, phase?: NumberSignal) => ParametricLine;
/** Spiral around the origin: a circle whose radius follows a signal, growing linearly from the center by default. */
export declare const spiral: (radius?: NumberSignal, turns?: NumberSignal, phase?: NumberSignal) => ParametricLine;
/** Horizontal triangle wave from x -0.5 to 0.5: sharp-cornered peaks, useful for hatching and stitched textures. */
export declare const zigzag: (amplitude?: NumberSignal, frequency?: NumberSignal) => ParametricLine;
/** Arguments are positional: wave(amplitude, frequency, phase). */
export declare const wave: (amplitude?: NumberSignal, frequency?: NumberSignal, phase?: NumberSignal) => ParametricLine;
/** Axis-aligned rectangle outline centered on the origin, traced clockwise from the top-left corner. */
export declare const box: (width?: NumberSignal, height?: NumberSignal) => ParametricLine;
/** Square outline centered on the origin: box() with equal sides. */
export declare const square: (size?: NumberSignal) => ParametricLine;
/** Give a line an intrinsic width so brushes paint it as a band instead of a hairline; width may vary along the line. */
export declare const ribbon: (source: ParametricLine, options?: {
	width?: NumberSignal;
}) => ParametricLine;
/**
 * Lissajous figure: closed looping curves from two sine frequencies (a, b).
 * Small integer ratios give elegant knots; delta shifts the crossing pattern.
 */
export declare const lissajous: (a?: NumberSignal, b?: NumberSignal, delta?: NumberSignal, radius?: NumberSignal) => ParametricLine;
/**
 * Weighted point-wise sum of up to five lines, e.g. a wave added onto a circle.
 * Pass [line, weight] tuples to control each contribution; weights may be signals.
 */
export declare function combineLines(...inputs: Array<ParametricLine | [
	ParametricLine,
	NumberSignal
]>): ParametricLine;
/** Wrap a line as a stackLines() modifier with optional weight and size signals. */
export declare const modifier: (line: ParametricLine, options?: {
	weight?: NumberSignal;
	size?: NumberSignal;
}) => LineModifier;
/**
 * Deforms a base line with virtual modifier lines while preserving the base line's bounds.
 * A modifier contributes only its deviation from the straight line joining its endpoints.
 */
export declare function stackLines(base: ParametricLine, ...modifiers: LineModifier[]): ParametricLine;
export interface LineBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}
/** Sampled axis-aligned bounding box of a line; useful for framing or fitting. */
export declare function boundsOfLine(source: ParametricLine, samples?: number): LineBounds;
/** Uniformly rescale and translate a line so its bounding box exactly fills the target bounds. */
export declare function fitLineToBounds(source: ParametricLine, target: LineBounds): ParametricLine;
/** Rotation is in radians. Scale is uniform. */
export declare function transformLine(source: ParametricLine, options?: {
	rotate?: NumberSignal;
	translate?: Vec2Signal;
	scale?: NumberSignal;
}): ParametricLine;
/**
 * Repeat one shape into `count` independently transformed copies: grids, rings,
 * scattered stamps. Each copy gets per-instance attributes and a translate /
 * scale / rotate transform driven by its index and normalized t.
 */
export declare function repeatInstances<Attributes extends Record<string, unknown> = Record<string, unknown>>(shape: ParametricLine, options: {
	count: number;
	attributes?: (instance: Omit<ConstructionInstance<Attributes>, "attributes">) => Attributes;
	transform?: (instance: ConstructionInstance<Attributes>) => InstanceTransform;
}): ParametricLine[];
/** Evaluate a line into explicit points with arc-length progress, for when you need the raw coordinates. */
export declare function sampleLine(source: ParametricLine, count?: number): SampledLine;
/**
 * Stamp copies of a shape at evenly spaced points along a guide line, rotated
 * to follow the guide's direction unless `align` is false. Scale and rotate
 * signals vary per copy, e.g. scales shrinking along a spiral.
 */
export declare function repeatAlong(shape: ParametricLine, guide: ParametricLine, options: {
	count: NumberSignal;
	scale?: NumberSignal;
	rotate?: NumberSignal;
	align?: boolean;
}): ParametricLine[];
export interface StreamlineOptions {
	/** Explicit seed points, or a count placed by blue-noise inside bounds. */
	seeds?: Vec2[] | number;
	/** Region to seed and confine lines. Default centered unit square. */
	bounds?: Rect;
	/** Integration step in world units. Default 0.004. */
	step?: number;
	/** Maximum steps per line. Default 200. */
	maxSteps?: number;
	/** Trace both directions from each seed. Default true. */
	bidirectional?: boolean;
	seed?: string;
}
/**
 * Trace streamlines through a vector field. Returns parametric lines that
 * plug directly into stroke() or any brush.
 */
export declare function streamlines(field: VectorField, options?: StreamlineOptions): ParametricLine[];
/** A parametric line that follows explicit points at constant speed. */
export declare function polylineLine(points: Vec2[]): ParametricLine;
export interface SampledPointAttributes extends Record<string, unknown> {
	sourceId: string;
	fieldValue: number;
	sampleIndex: number;
}
export declare function samplePointsInRects<Attributes extends Record<string, unknown>>(rectangles: ReadonlyArray<Element$1<Rect, Attributes>>, options: {
	seed: string;
	candidatesPerArea: number;
	field: (rectangle: Element$1<Rect, Attributes>) => ScalarField;
	acceptance?: (fieldValue: number) => number;
}): Array<Element$1<Vec2, SampledPointAttributes>>;
export declare function scene(options?: {
	width?: number;
	height?: number;
	background?: ColorValue;
}): Scene;
export declare function pointLayer<Attributes extends Record<string, unknown>>(points: Collection<Vec2, Attributes>, style: {
	radius: ValueSource<(typeof points)[number], number>;
	color: ValueSource<(typeof points)[number], ColorValue>;
}): PointMark[];
export declare function rectangleLayer<Attributes extends Record<string, unknown>>(rectangles: Collection<Rect, Attributes>, style: {
	color: ValueSource<(typeof rectangles)[number], ColorValue>;
}): RectangleMark[];
export declare function pathLayer(paths: PathMark[]): PathMark[];
export declare function composeScene(base: Scene, layers: Array<{
	points?: PointMark[];
	rectangles?: RectangleMark[];
	paths?: PathMark[];
	strokes?: StrokeMark[];
	polygons?: PolygonMark[];
}>): Scene;
export declare function frame(source: Scene, options: {
	center?: Vec2;
	scale?: number | Vec2;
}): Scene;
export declare function inset<Attributes extends Record<string, unknown>>(rectangles: Collection<Rect, Attributes>, amount: ValueSource<(typeof rectangles)[number], number>): Collection<Rect, Attributes>;
export declare function scaleRects<Attributes extends Record<string, unknown>>(rectangles: Collection<Rect, Attributes>, amount: ValueSource<(typeof rectangles)[number], number>): Collection<Rect, Attributes>;
export declare function translatePoints<Attributes extends Record<string, unknown>>(points: Collection<Vec2, Attributes>, offset: ValueSource<(typeof points)[number], Vec2>): Collection<Vec2, Attributes>;
export declare function rotatePoints<Attributes extends Record<string, unknown>>(points: Collection<Vec2, Attributes>, angle: ValueSource<(typeof points)[number], number>, origin?: ValueSource<(typeof points)[number], Vec2>): Collection<Vec2, Attributes>;
export interface SubdivisionAttributes extends Record<string, unknown> {
	depth: number;
	parentId: string | null;
	area: number;
	splitDirection: "horizontal" | "vertical" | null;
}
export declare function subdivideRectangle(root: Rect, options: {
	seed: string;
	maxDepth: number;
	shouldSplit?: (element: Element$1<Rect, SubdivisionAttributes>) => boolean;
	splitRatio?: (element: Element$1<Rect, SubdivisionAttributes>, randomValue: number) => number;
	splitDirection?: (element: Element$1<Rect, SubdivisionAttributes>, randomValue: number) => "horizontal" | "vertical";
	minimumWidth?: number;
	minimumHeight?: number;
}): Collection<Rect, SubdivisionAttributes>;
export interface Brush {
	paint(line: ParametricLine, options?: {
		samples?: number;
		seed?: string;
	}): PointMark[];
}
interface BrushOptions {
	size?: NumberSignal;
	color?: ColorSignal;
	opacity?: NumberSignal;
	spacing?: NumberSignal;
	jitter?: NumberSignal;
	softness?: NumberSignal;
	/** `multiply` darkens overlaps like layered ink. */
	blend?: BlendMode;
}
export interface StippleContext {
	path: ReturnType<typeof progress>;
	across: number;
	instance: ParametricLine["instance"];
}
export declare function roundBrush(options?: BrushOptions): Brush;
export declare function sprayBrush(options?: BrushOptions & {
	spread?: NumberSignal;
	density?: NumberSignal;
}): Brush;
export declare function bristleBrush(options?: BrushOptions & {
	width?: NumberSignal;
	bristles?: NumberSignal;
}): Brush;
export declare function combineBrushes(...brushes: Brush[]): Brush;
export declare function stippleBrush(options?: {
	size?: number | ((context: StippleContext) => number);
	color?: ColorValue | ((context: StippleContext) => ColorValue);
	opacity?: number | ((context: StippleContext) => number);
	softness?: number | ((context: StippleContext) => number);
	density?: number | ((context: StippleContext) => number);
	candidatesPerArea?: number;
	/** `multiply` darkens overlaps like layered ink. */
	blend?: BlendMode;
}): Brush;
export interface StrokeStyle {
	/** Stroke width in world units; may vary along the stroke. Default 0.01. */
	width?: NumberSignal;
	color?: ColorSignal;
	opacity?: NumberSignal;
	/** 0..1 dry-brush breakup along the edges. */
	grain?: number;
	/** 0..1 darkening toward the edges, like wet media. */
	wetness?: number;
	blend?: BlendMode;
}
/** Paint one parametric line as a GPU brush stroke. */
export declare function stroke(line: ParametricLine, style?: StrokeStyle, options?: {
	samples?: number;
	seed?: string;
}): StrokeMark;
/** Paint many parametric lines with one style. */
export declare function strokes(lines: ParametricLine[], style?: StrokeStyle, options?: {
	samples?: number;
	seed?: string;
}): StrokeMark[];
/**
 * Wrap a width signal with smooth tapering toward both ends, like a brush
 * lifting off the paper. `amount` 0 is no taper, 1 is a full point at ends.
 */
export declare function taper(width: NumberSignal, amount?: number): (context: Progress) => number;
export interface PolygonStyle {
	color?: ColorValue;
	opacity?: number;
	blend?: BlendMode;
}
/** A filled simple polygon from explicit points. */
export declare function polygon(points: Vec2[], style?: PolygonStyle): PolygonMark;
/** A filled regular polygon. */
export declare function regularPolygon(sides: number, radius: number, style?: PolygonStyle & {
	center?: Vec2;
	rotate?: number;
}): PolygonMark;
/**
 * An organic closed blob: a circle whose radius wobbles deterministically.
 * `wobble` 0 is a circle; 0.5 is strongly irregular.
 */
export declare function blob(seed: string, options?: {
	center?: Vec2;
	radius?: number;
	wobble?: number;
	lobes?: number;
	vertices?: number;
}, style?: PolygonStyle): PolygonMark;
export declare const dither: (strength?: number, scale?: number) => PostEffect;
export declare const chromaticAberration: (amount?: number, angle?: number) => PostEffect;
/** Film grain strength: 0 is off; keep subtle (<= 0.06). */
export declare const grain: (amount?: number, scale?: number, seed?: number) => PostEffect;
/** Edge darkening strength: 0 is off, 1 fully black edges. */
export declare const vignette: (amount?: number, softness?: number) => PostEffect;
/**
 * Contrast MULTIPLIER around mid-gray: 1 is neutral (unlike the other
 * effects, 0 is not!), 1.1 is a subtle boost, below 1 flattens toward gray.
 */
export declare const contrast: (amount?: number) => PostEffect;
export declare function post(scene: Scene, ...effects: PostEffect[]): Scene;
interface RepeatOptions {
	count: NumberSignal;
	along: ParametricLine;
	scale?: NumberSignal;
	rotate?: NumberSignal;
	align?: boolean;
}
interface InstanceRepeatOptions<Attributes extends Record<string, unknown>> {
	count: number;
	attributes?: (instance: Omit<ConstructionInstance<Attributes>, "attributes">) => Attributes;
	transform?: (instance: ConstructionInstance<Attributes>) => InstanceTransform;
}
declare class ArtworkBuilder {
	private construction;
	private brushes;
	private strokeStyles;
	private extraPolygons;
	private effects;
	private background;
	private framing;
	paper(color: ColorValue): this;
	frame(options: {
		center?: Vec2;
		scale?: number | Vec2;
	}): this;
	construct(...lines: ParametricLine[]): this;
	repeat<Attributes extends Record<string, unknown> = Record<string, unknown>>(shape: ParametricLine, options: RepeatOptions | InstanceRepeatOptions<Attributes>): this;
	brush(...brushes: Brush[]): this;
	/** Paint every constructed line as a GPU brush stroke. */
	stroke(...styles: StrokeStyle[]): this;
	/** Add filled polygon marks (see polygon(), regularPolygon(), blob()). */
	polygons(...marks: PolygonMark[]): this;
	post(...effects: PostEffect[]): this;
	build(options?: {
		samples?: number;
		seed?: string;
	}): Scene;
}
export declare const art: () => ArtworkBuilder;
export declare const along: (line: ParametricLine) => ParametricLine;
type StudyParameterValue = string | number | boolean;
type StudyParameters = Record<string, StudyParameterValue>;
interface NumberParameterDefinition {
	type: "number" | "integer";
	label: string;
	description: string;
	group: string;
	default: number;
	minimum: number;
	maximum: number;
	step: number;
	sweep?: boolean;
}
interface StringParameterDefinition {
	type: "string" | "color";
	label: string;
	description: string;
	group: string;
	default: string;
	pattern?: string;
}
interface BooleanParameterDefinition {
	type: "boolean";
	label: string;
	description: string;
	group: string;
	default: boolean;
}
type StudyParameterDefinition = NumberParameterDefinition | StringParameterDefinition | BooleanParameterDefinition;
type StudyParameterDefinitions<Parameters extends StudyParameters> = {
	[Key in keyof Parameters]: StudyParameterDefinition;
};
export declare const FIELDNOTE_ART_API_VERSION = 1;
declare const artworkDefinition: unique symbol;
interface ArtworkDimensions {
	width: number;
	height: number;
}
export interface ArtworkFrame<Parameters extends StudyParameters = StudyParameters> {
	parameters: Readonly<Parameters>;
	seed: string;
	dimensions: Readonly<ArtworkDimensions>;
	quality: "preview" | "export";
	revision: number;
	signal: AbortSignal;
	time: number;
	delta: number;
}
export interface ArtworkInstance<Parameters extends StudyParameters = StudyParameters> {
	update?(frame: ArtworkFrame<Parameters>): void;
	render(frame: ArtworkFrame<Parameters>): Scene;
	dispose?(): void;
}
export interface ArtworkDefinition<Parameters extends StudyParameters = StudyParameters> {
	readonly [artworkDefinition]: true;
	id: string;
	apiVersion: number;
	parameters: StudyParameterDefinitions<Parameters>;
	setup?(frame: ArtworkFrame<Parameters>): void | ArtworkInstance<Parameters>;
	create?(frame: ArtworkFrame<Parameters>): Scene;
}
interface ArtworkDefinitionInput<Parameters extends StudyParameters> {
	id: string;
	apiVersion?: number;
	parameters: StudyParameterDefinitions<Parameters>;
	setup?(frame: ArtworkFrame<Parameters>): void | ArtworkInstance<Parameters>;
	create?(frame: ArtworkFrame<Parameters>): Scene;
}
export declare function defineArtwork<Parameters extends StudyParameters>(input: ArtworkDefinitionInput<Parameters>): ArtworkDefinition<Parameters>;

export {
	Element$1 as Element,
};

export {};
