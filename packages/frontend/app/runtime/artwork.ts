import type { Scene } from '../generative/types.ts'
import type {
  StudyParameterDefinitions,
  StudyParameters,
} from '../study-definition.ts'

export const FIELDNOTE_ART_API_VERSION = 1

const artworkDefinition = Symbol.for('fieldnote.artwork-definition')

export interface ArtworkDimensions {
  width: number
  height: number
}

export interface ArtworkFrame<Parameters extends StudyParameters = StudyParameters> {
  parameters: Readonly<Parameters>
  seed: string
  dimensions: Readonly<ArtworkDimensions>
  quality: 'preview' | 'export'
  revision: number
  signal: AbortSignal
  time: number
  delta: number
}

export interface ArtworkInstance<Parameters extends StudyParameters = StudyParameters> {
  update?(frame: ArtworkFrame<Parameters>): void
  render(frame: ArtworkFrame<Parameters>): Scene
  dispose?(): void
}

export interface ArtworkDefinition<Parameters extends StudyParameters = StudyParameters> {
  readonly [artworkDefinition]: true
  id: string
  apiVersion: number
  parameters: StudyParameterDefinitions<Parameters>
  setup?(frame: ArtworkFrame<Parameters>): void | ArtworkInstance<Parameters>
  create?(frame: ArtworkFrame<Parameters>): Scene
}

export interface ArtworkDefinitionInput<Parameters extends StudyParameters> {
  id: string
  apiVersion?: number
  parameters: StudyParameterDefinitions<Parameters>
  setup?(frame: ArtworkFrame<Parameters>): void | ArtworkInstance<Parameters>
  create?(frame: ArtworkFrame<Parameters>): Scene
}

export function defineArtwork<Parameters extends StudyParameters>(
  input: ArtworkDefinitionInput<Parameters>,
): ArtworkDefinition<Parameters> {
  if (!input || typeof input !== 'object') throw new TypeError('Artwork definition must be an object')
  if (!input.id || typeof input.id !== 'string') throw new TypeError('Artwork id must be a non-empty string')
  if (!input.parameters || typeof input.parameters !== 'object') {
    throw new TypeError('Artwork parameters must be an object')
  }
  if (typeof input.setup !== 'function' && typeof input.create !== 'function') {
    throw new TypeError('Artwork must define setup() or create()')
  }
  return Object.freeze({
    ...input,
    apiVersion: input.apiVersion ?? FIELDNOTE_ART_API_VERSION,
    [artworkDefinition]: true as const,
  })
}

export function isArtworkDefinition(value: unknown): value is ArtworkDefinition {
  return Boolean(
    value &&
      typeof value === 'object' &&
      (value as Partial<ArtworkDefinition>)[artworkDefinition] === true,
  )
}
