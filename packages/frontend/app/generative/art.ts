import type { Brush } from './brushes.ts'
import { fill, stroke, type PolygonStyle, type StrokeStyle } from './strokes.ts'
import type { PolygonMark } from './types.ts'
import { repeatAlong, repeatInstances, type ConstructionInstance, type InstanceTransform, type ParametricLine } from './lines.ts'
import { scene } from './scene.ts'
import type { NumberSignal } from './signals.ts'
import { currentArtworkSeed } from './seed-context.ts'
import type { ColorValue, Scene } from './types.ts'
import type { Vec2 } from './types.ts'

interface RepeatOptions {
  count: NumberSignal
  along: ParametricLine
  scale?: NumberSignal
  rotate?: NumberSignal
  align?: boolean
}

interface InstanceRepeatOptions<Attributes extends Record<string, unknown>> {
  count: number
  attributes?: (instance: Omit<ConstructionInstance<Attributes>, 'attributes'>) => Attributes
  transform?: (instance: ConstructionInstance<Attributes>) => InstanceTransform
}

class ArtworkBuilder {
  private construction: ParametricLine[] = []
  private brushes: Brush[] = []
  private strokeStyles: StrokeStyle[] = []
  private fillStyles: PolygonStyle[] = []
  private extraPolygons: PolygonMark[] = []
  private background: ColorValue = '#ffffff'
  private framing: { center?: Vec2; scale?: number | Vec2 } = {}

  paper(color: ColorValue): this {
    this.background = color
    return this
  }

  frame(options: { center?: Vec2; scale?: number | Vec2 }): this {
    this.framing = options
    return this
  }

  construct(...lines: ParametricLine[]): this {
    this.construction.push(...lines)
    return this
  }

  repeat<Attributes extends Record<string, unknown> = Record<string, unknown>>(
    shape: ParametricLine,
    options: RepeatOptions | InstanceRepeatOptions<Attributes>,
  ): this {
    this.construction.push(...('along' in options
      ? repeatAlong(shape, options.along, options)
      : repeatInstances(shape, options)))
    return this
  }

  brush(...brushes: Brush[]): this {
    this.brushes.push(...brushes)
    return this
  }

  /** Paint every constructed line as a GPU brush stroke. */
  stroke(...styles: StrokeStyle[]): this {
    this.strokeStyles.push(...(styles.length > 0 ? styles : [{}]))
    return this
  }

  /** Add filled polygon marks (see polygon() and fill()). */
  polygons(...marks: PolygonMark[]): this {
    this.extraPolygons.push(...marks)
    return this
  }

  /** Fill every constructed closed shape as a crisp flat polygon. */
  fill(...styles: PolygonStyle[]): this {
    this.fillStyles.push(...(styles.length > 0 ? styles : [{}]))
    return this
  }

  build(options: { samples?: number; seed?: string } = {}): Scene {
    let output = scene({ background: this.background })
    output.points = this.construction.flatMap((line, lineIndex) =>
      this.brushes.flatMap((brush, brushIndex) =>
        brush.paint(line, {
          samples: options.samples,
          seed: `${options.seed ?? currentArtworkSeed()}:${lineIndex}:${brushIndex}`,
        }),
      ),
    )
    output.strokes = this.construction.flatMap((line, lineIndex) =>
      this.strokeStyles.map((style, styleIndex) =>
        stroke(line, style, {
          samples: options.samples,
          seed: `${options.seed ?? currentArtworkSeed()}:stroke:${lineIndex}:${styleIndex}`,
        }),
      ),
    )
    output.polygons = [
      ...this.construction.flatMap((line) => this.fillStyles.map((style) => fill(line, style, { samples: options.samples }))),
      ...this.extraPolygons,
    ]
    let scale = typeof this.framing.scale === 'number'
      ? { x: this.framing.scale, y: this.framing.scale }
      : this.framing.scale ?? { x: 1, y: 1 }
    output.camera = {
      center: this.framing.center ?? { x: 0, y: 0 },
      scale,
    }
    return output
  }
}

export const art = (): ArtworkBuilder => new ArtworkBuilder()
export const along = (line: ParametricLine): ParametricLine => line
