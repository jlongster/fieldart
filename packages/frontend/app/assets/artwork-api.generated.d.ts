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
/** `multiply` multiplies color components where marks overlap; `normal` is standard alpha-over. */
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
 * the GPU with optional edge grain and edge darkening.
 */
export interface StrokeMark {
	points: Vec2[];
	/** Per-point stroke width in world units. Same length as points. */
	widths: number[];
	/** Per-point color. Same length as points. */
	colors: Rgba[];
	/** 0..1 breakup along the edges. */
	grain?: number;
	/** 0..1 darkening toward the stroke edges. */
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
type PostEffect = {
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
export interface RandomSource {
	float(): number;
	range(minimum: number, maximum: number): number;
	integer(minimum: number, maximum: number): number;
	boolean(probability?: number): boolean;
	pick<Value>(values: readonly Value[]): Value;
	fork(namespace: string | number): RandomSource;
}
export declare function random(seed: string): RandomSource;
export declare function randomFor(seed: string, ...address: Array<string | number>): RandomSource;
export declare function clamp(value: number, minimum?: number, maximum?: number): number;
export declare function lerp(start: number, end: number, amount: number): number;
export declare function remap(value: number, source: [
	number,
	number
], target: [
	number,
	number
], shouldClamp?: boolean): number;
export declare function smoothstep(edge0: number, edge1: number, value: number): number;
export declare function oklch(l: number, c: number, h: number, alpha?: number): Oklch;
export declare function color(value: ColorValue): Rgba;
export declare function withAlpha(value: ColorValue, alpha: number): Rgba;
export declare function mixColor(first: ColorValue, second: ColorValue, amount: number): Rgba;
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
export declare const point: (x: number, y: number) => Vec2;
export declare const rectangle: (x: number, y: number, width: number, height: number) => Rect;
export interface NoiseOptions {
	/** Feature frequency: how many noise cells span one world unit. Default 4. */
	frequency?: number;
	offset?: Vec2;
}
/**
 * Deterministic 2D gradient noise seeded by string. Values are in [-1, 1],
 * continuous, and identical for identical seeds on every platform.
 */
export declare function noise(seed: string, options?: NoiseOptions): ScalarField;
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
declare const progress: (t?: number, overrides?: Partial<Progress>) => Progress;
export interface ParametricLine {
	point(context: Progress): Vec2;
	ribbonWidth?: NumberSignal;
	instance?: ConstructionInstance;
	/** Parameter values of sharp corners, so fills and outlines hit them exactly. */
	cornerParameters?: number[];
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
/** Straight line between two points. Does not accept another ParametricLine or an options object. */
export declare const line: (from?: Vec2Signal, to?: Vec2Signal) => ParametricLine;
/** Circular arc around the origin. `turns` above 1 wraps multiple times; below 1 draws a partial arc. */
export declare const circle: (radius?: NumberSignal, turns?: NumberSignal, phase?: NumberSignal) => ParametricLine;
/** Spiral around the origin: a circle whose radius follows a signal, growing linearly from the center by default. */
export declare const spiral: (radius?: NumberSignal, turns?: NumberSignal, phase?: NumberSignal) => ParametricLine;
/** Horizontal triangle wave from x -0.5 to 0.5 with sharp-cornered peaks. */
export declare const zigzag: (amplitude?: NumberSignal, frequency?: NumberSignal) => ParametricLine;
/** Arguments are positional: wave(amplitude, frequency, phase). */
export declare const wave: (amplitude?: NumberSignal, frequency?: NumberSignal, phase?: NumberSignal) => ParametricLine;
/** Axis-aligned rectangle outline centered on the origin, traced clockwise from the top-left corner. */
export declare const box: (width?: NumberSignal, height?: NumberSignal) => ParametricLine;
/** Square outline centered on the origin: box() with equal sides. */
export declare const square: (size?: NumberSignal) => ParametricLine;
/** Regular polygon outline centered on the origin: ngon(6, 0.3) is a hexagon. */
export declare const ngon: (sides?: number, radius?: number, phase?: number) => ParametricLine;
/** Star outline centered on the origin, alternating between outer and inner radii. */
export declare const star: (points?: number, outer?: number, inner?: number, phase?: number) => ParametricLine;
/** A closed piecewise-linear shape through explicit corner points. */
export declare function closedPolyline(corners: Vec2[]): ParametricLine;
/** Give a line an intrinsic width so brushes paint it as a band instead of a hairline; width may vary along the line. */
export declare const ribbon: (source: ParametricLine, options?: {
	width?: NumberSignal;
}) => ParametricLine;
/**
 * Lissajous figure: closed looping curves from two sine frequencies (a, b).
 * Delta shifts the crossing pattern.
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
/** Rotation is in radians. Scale is uniform. */
export declare function transformLine(source: ParametricLine, options?: {
	rotate?: NumberSignal;
	translate?: Vec2Signal;
	scale?: NumberSignal;
}): ParametricLine;
/**
 * Repeat one shape into `count` independently transformed copies. Each copy
 * gets per-instance attributes and a translate / scale / rotate transform
 * driven by its index and normalized t.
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
 * signals vary per copy.
 */
export declare function repeatAlong(shape: ParametricLine, guide: ParametricLine, options: {
	count: NumberSignal;
	scale?: NumberSignal;
	rotate?: NumberSignal;
	align?: boolean;
}): ParametricLine[];
/**
 * One position produced by a layout. Cells carry enough context to vary each
 * placed shape: normalized t across the layout, row and column for grids, the
 * cell's own extent, and a per-cell seeded random stream.
 */
export interface LayoutCell {
	position: Vec2;
	index: number;
	count: number;
	/** Normalized 0..1 position in the layout order. */
	t: number;
	row: number;
	column: number;
	/** The cell's extent, useful for sizing shapes to fit. */
	width: number;
	height: number;
	random: RandomSource;
}
/** Rows × columns of evenly spaced cells covering the bounds. */
export declare function grid(options: {
	columns: number;
	rows?: number;
	bounds?: Rect;
	seed?: string;
}): LayoutCell[];
/** Organically even blue-noise cells: no two closer than minimumDistance. */
export declare function scatter(options: {
	seed: string;
	minimumDistance?: number;
	count?: number;
	bounds?: Rect;
}): LayoutCell[];
/** Recursive rectangle partition: unequal cells, Mondrian-like. Gap insets every cell. */
export declare function partition(options: {
	seed: string;
	depth?: number;
	splitChance?: number;
	bounds?: Rect;
	gap?: number;
	minimumSize?: number;
}): LayoutCell[];
/**
 * Stamp one shape at every cell. Scale and rotate are constants or functions
 * of the cell, which is where per-instance variation lives.
 */
export declare function place(shape: ParametricLine, cells: LayoutCell[], options?: {
	scale?: number | ((cell: LayoutCell) => number);
	rotate?: number | ((cell: LayoutCell) => number);
}): ParametricLine[];
export interface StrokeStyle {
	/** Stroke width in world units; may vary along the stroke. Default 0.01. */
	width?: NumberSignal;
	color?: ColorSignal;
	opacity?: NumberSignal;
	/** 0..1 breakup along the edges. */
	grain?: number;
	/** 0..1 darkening toward the edges. */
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
 * Wrap a width signal with smooth tapering toward both ends.
 * `amount` 0 is no taper, 1 is a full point at ends.
 */
export declare function taper(width: NumberSignal, amount?: number): (context: Progress) => number;
export interface PolygonStyle {
	color?: ColorValue;
	opacity?: number;
	blend?: BlendMode;
}
/** Fill a closed shape as a crisp flat polygon. */
export declare function fill(line: ParametricLine, style?: PolygonStyle, options?: {
	samples?: number;
}): PolygonMark;
/** Fill many closed shapes with one style. */
export declare function fills(lines: ParametricLine[], style?: PolygonStyle, options?: {
	samples?: number;
}): PolygonMark[];
/** A filled simple polygon from explicit points. */
export declare function polygon(points: Vec2[], style?: PolygonStyle): PolygonMark;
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
	/** `multiply` multiplies color components where marks overlap. */
	blend?: BlendMode;
}
interface StippleContext {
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
	/** `multiply` multiplies color components where marks overlap. */
	blend?: BlendMode;
}): Brush;
export declare function scene(options?: {
	width?: number;
	height?: number;
	background?: ColorValue;
}): Scene;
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
	private fillStyles;
	private extraPolygons;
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
	/** Add filled polygon marks (see polygon() and fill()). */
	polygons(...marks: PolygonMark[]): this;
	/** Fill every constructed closed shape as a crisp flat polygon. */
	fill(...styles: PolygonStyle[]): this;
	build(options?: {
		samples?: number;
		seed?: string;
	}): Scene;
}
export declare const art: () => ArtworkBuilder;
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

export {};
