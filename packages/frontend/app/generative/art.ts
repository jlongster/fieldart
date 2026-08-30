import type { Brush } from './brushes.ts'
import { stroke, type StrokeStyle } from './strokes.ts'
import type { PolygonMark } from './types.ts'
import { repeatAlong, repeatInstances, type ConstructionInstance, type InstanceTransform, type ParametricLine } from './lines.ts'
import { post } from './post.ts'
import { scene } from './scene.ts'
import type { NumberSignal } from './signals.ts'
import { currentArtworkSeed } from './seed-context.ts'
import type { ColorValue, PostEffect, Scene } from './types.ts'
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
  private extraPolygons: PolygonMark[] = []
  private effects: PostEffect[] = []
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

  /** Add filled polygon marks (see polygon(), regularPolygon(), blob()). */
  polygons(...marks: PolygonMark[]): this {
    this.extraPolygons.push(...marks)
    return this
  }

  post(...effects: PostEffect[]): this {
    this.effects.push(...effects)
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
    output.polygons = [...this.extraPolygons]
    let scale = typeof this.framing.scale === 'number'
      ? { x: this.framing.scale, y: this.framing.scale }
      : this.framing.scale ?? { x: 1, y: 1 }
    output.camera = {
      center: this.framing.center ?? { x: 0, y: 0 },
      scale,
    }
    return post(output, ...this.effects)
  }
}

export const art = (): ArtworkBuilder => new ArtworkBuilder()
export const along = (line: ParametricLine): ParametricLine => line
