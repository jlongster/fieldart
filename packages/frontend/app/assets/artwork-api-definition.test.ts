import { describe, expect, test } from 'bun:test'

import artworkApiDefinition from './artwork-api.generated.d.ts?raw'

describe('model-facing artwork API definition', () => {
  test('documents the artwork module and parameter contracts', () => {
    expect(artworkApiDefinition).toContain('Generated from app/generative/public.ts. Do not edit.')
    expect(artworkApiDefinition).toContain('export declare function defineArtwork')
    expect(artworkApiDefinition).toContain('type: "number" | "integer"')
    expect(artworkApiDefinition).toContain('create?(frame: ArtworkFrame<Parameters>): Scene')
  })

  test('documents positional line signatures that generated code must not confuse', () => {
    expect(artworkApiDefinition).toContain('line: (from?: Vec2Signal, to?: Vec2Signal) => ParametricLine')
    expect(artworkApiDefinition).toContain('wave: (amplitude?: NumberSignal, frequency?: NumberSignal, phase?: NumberSignal) => ParametricLine')
    expect(artworkApiDefinition).toContain('Does not accept another ParametricLine or an options object')
    expect(artworkApiDefinition).toContain('Arguments are positional: wave(amplitude, frequency, phase)')
  })

  test('documents brushes, scenes, and the fluent builder', () => {
    expect(artworkApiDefinition).toContain('export declare function roundBrush(options?: BrushOptions): Brush')
    expect(artworkApiDefinition).toContain('stippleBrush(options?:')
    expect(artworkApiDefinition).toContain('export declare function composeScene(')
    expect(artworkApiDefinition).toContain('declare class ArtworkBuilder')
  })
})
