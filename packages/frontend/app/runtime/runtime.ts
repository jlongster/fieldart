import type { Scene } from '../generative/types.ts'
import {
  FIELDNOTE_ART_API_VERSION,
  isArtworkDefinition,
  type ArtworkDefinition,
  type ArtworkDimensions,
  type ArtworkFrame,
  type ArtworkInstance,
} from './artwork.ts'
import type { StudyParameterValue, StudyParameters } from '../study-definition.ts'
import { withArtworkSeed } from '../generative/seed-context.ts'
import { isColor } from '../generative/color.ts'
import { randomUUID } from '../random-uuid.ts'

export type RuntimeDiagnosticKind = 'load' | 'contract' | 'evaluation' | 'render'

export interface RuntimeDiagnostic {
  kind: RuntimeDiagnosticKind
  message: string
  revision: number
  filename?: string
  stack?: string
}

export type RuntimeStatus =
  | { state: 'idle' }
  | { state: 'loading'; revision: number; runningRevision?: number }
  | { state: 'running'; revision: number }
  | { state: 'error'; failedRevision: number; runningRevision?: number }

export interface ArtworkModule {
  default?: unknown
}

export interface LoadedArtworkModule {
  module: ArtworkModule
  dispose(): void
}

export type ArtworkModuleLoader = (request: LoadSourceRequest) => Promise<LoadedArtworkModule>

export interface LoadSourceRequest {
  source: string
  revision: number
  filename?: string
}

export interface LoadResult {
  accepted: boolean
  revision: number
  scene?: Scene
  diagnostic?: RuntimeDiagnostic
}

export interface ArtworkRuntimeOptions {
  loadModule: ArtworkModuleLoader
  dimensions?: ArtworkDimensions
  quality?: 'preview' | 'export'
  seed?: string
  now?: () => number
}

interface RunningArtwork {
  revision: number
  definition: ArtworkDefinition
  instance: ArtworkInstance
  module: LoadedArtworkModule
  controller: AbortController
  parameters: StudyParameters
  scene: Scene
  time: number
}

export class ArtworkRuntime {
  private active?: RunningArtwork
  private requestedRevision = -1
  private status: RuntimeStatus = { state: 'idle' }
  private diagnostics: RuntimeDiagnostic[] = []
  private readonly dimensions: ArtworkDimensions
  private readonly quality: 'preview' | 'export'
  private readonly now: () => number
  private seed: string

  constructor(private readonly options: ArtworkRuntimeOptions) {
    this.dimensions = options.dimensions ?? { width: 11, height: 17 }
    this.quality = options.quality ?? 'preview'
    this.seed = options.seed ?? 'fieldnote'
    this.now = options.now ?? (() => performance.now())
  }

  async loadSource(request: LoadSourceRequest): Promise<LoadResult> {
    if (!Number.isSafeInteger(request.revision) || request.revision < 0) {
      throw new RangeError('Revision must be a non-negative safe integer')
    }
    if (request.revision <= this.requestedRevision) {
      return { accepted: false, revision: request.revision }
    }

    this.requestedRevision = request.revision
    this.status = {
      state: 'loading',
      revision: request.revision,
      runningRevision: this.active?.revision,
    }

    let loaded: LoadedArtworkModule | undefined
    let candidate: RunningArtwork | undefined
    try {
      loaded = await this.options.loadModule(request)
      if (request.revision !== this.requestedRevision) {
        loaded.dispose()
        return { accepted: false, revision: request.revision }
      }
      let definition = validateDefinition(loaded.module.default)
      let parameters = reconcileParameters(this.active?.parameters, definition)
      candidate = this.start(definition, loaded, request.revision, parameters)
      validateScene(candidate.scene)

      if (request.revision !== this.requestedRevision) {
        disposeRunning(candidate)
        return { accepted: false, revision: request.revision }
      }

      let previous = this.active
      this.active = candidate
      this.status = { state: 'running', revision: request.revision }
      this.diagnostics = []
      if (previous) disposeRunning(previous)
      return { accepted: true, revision: request.revision, scene: candidate.scene }
    } catch (error) {
      if (candidate) disposeRunning(candidate)
      else loaded?.dispose()
      let diagnostic = serializeDiagnostic(error, request, classifyError(error))
      if (request.revision === this.requestedRevision) {
        this.diagnostics = [diagnostic]
        this.status = {
          state: 'error',
          failedRevision: request.revision,
          runningRevision: this.active?.revision,
        }
      }
      return { accepted: false, revision: request.revision, diagnostic }
    }
  }

  restart(options: { preserveParameters?: boolean; preserveSeed?: boolean } = {}): Scene {
    let current = this.active
    if (!current) throw new Error('No artwork is running')
    let parameters = options.preserveParameters === false
      ? defaultsFor(current.definition)
      : current.parameters
    if (options.preserveSeed === false) this.seed = randomUUID()

    let replacement = this.start(
      current.definition,
      current.module,
      current.revision,
      parameters,
    )
    validateScene(replacement.scene)
    current.controller.abort()
    current.instance.dispose?.()
    this.active = replacement
    this.status = { state: 'running', revision: replacement.revision }
    this.diagnostics = []
    return replacement.scene
  }

  setParameters(values: Record<string, unknown>): Scene {
    let current = this.active
    if (!current) throw new Error('No artwork is running')
    let next = reconcileParameters({ ...current.parameters, ...values }, current.definition)
    current.parameters = next
    return this.evaluate(current, 0)
  }

  frame(time = this.now()): Scene {
    let current = this.active
    if (!current) throw new Error('No artwork is running')
    let delta = Math.max(0, time - current.time)
    current.time = time
    return this.evaluate(current, delta)
  }

  getStatus(): RuntimeStatus {
    return this.status
  }

  getDiagnostics(): readonly RuntimeDiagnostic[] {
    return this.diagnostics
  }

  getParameters(): Readonly<StudyParameters> | undefined {
    return this.active ? { ...this.active.parameters } : undefined
  }

  getDefinition(): ArtworkDefinition | undefined {
    return this.active?.definition
  }

  getScene(): Scene | undefined {
    return this.active?.scene
  }

  dispose(): void {
    this.requestedRevision = Number.MAX_SAFE_INTEGER
    if (this.active) disposeRunning(this.active)
    this.active = undefined
    this.status = { state: 'idle' }
    this.diagnostics = []
  }

  private start(
    definition: ArtworkDefinition,
    module: LoadedArtworkModule,
    revision: number,
    parameters: StudyParameters,
  ): RunningArtwork {
    let controller = new AbortController()
    let initialTime = this.now()
    let frame = this.createFrame(revision, parameters, controller.signal, initialTime, 0)
    let instance: ArtworkInstance | undefined
    try {
      let setupResult = withArtworkSeed(this.seed, () => definition.setup?.(frame))
      if (setupResult) instance = setupResult
      else if (definition.create) instance = { render: definition.create }
      else throw new TypeError('Artwork setup() must return an instance when create() is absent')
      if (typeof instance.render !== 'function') {
        throw new TypeError('Artwork instance must define render()')
      }
      let runningInstance = instance
      let scene = withArtworkSeed(this.seed, () => runningInstance.render(frame))
      return { revision, definition, instance, module, controller, parameters, scene, time: initialTime }
    } catch (error) {
      controller.abort()
      instance?.dispose?.()
      throw error
    }
  }

  private evaluate(current: RunningArtwork, delta: number): Scene {
    try {
      let frame = this.createFrame(
        current.revision,
        current.parameters,
        current.controller.signal,
        current.time,
        delta,
      )
      withArtworkSeed(this.seed, () => current.instance.update?.(frame))
      let scene = withArtworkSeed(this.seed, () => current.instance.render(frame))
      validateScene(scene)
      current.scene = scene
      this.status = { state: 'running', revision: current.revision }
      this.diagnostics = []
      return scene
    } catch (error) {
      let diagnostic = serializeDiagnostic(error, { revision: current.revision }, 'render')
      this.diagnostics = [diagnostic]
      this.status = {
        state: 'error',
        failedRevision: current.revision,
        runningRevision: current.revision,
      }
      return current.scene
    }
  }

  private createFrame(
    revision: number,
    parameters: StudyParameters,
    signal: AbortSignal,
    time: number,
    delta: number,
  ): ArtworkFrame {
    return {
      parameters,
      seed: this.seed,
      dimensions: this.dimensions,
      quality: this.quality,
      revision,
      signal,
      time,
      delta,
    }
  }
}

function validateDefinition(value: unknown): ArtworkDefinition {
  if (!isArtworkDefinition(value)) {
    throw new ArtworkContractError('Default export must be created by defineArtwork()')
  }
  if (value.apiVersion !== FIELDNOTE_ART_API_VERSION) {
    throw new ArtworkContractError(
      `Artwork API version ${value.apiVersion} is not supported; expected ${FIELDNOTE_ART_API_VERSION}`,
    )
  }
  return value
}

function defaultsFor(definition: ArtworkDefinition): StudyParameters {
  return Object.fromEntries(
    Object.entries(definition.parameters).map(([key, parameter]) => [key, parameter.default]),
  )
}

export function reconcileParameters(
  previous: Readonly<Record<string, unknown>> | undefined,
  definition: ArtworkDefinition,
): StudyParameters {
  let next: StudyParameters = {}
  for (let [key, parameter] of Object.entries(definition.parameters)) {
    let value = previous?.[key]
    next[key] = isCompatibleParameter(value, parameter) ? value : parameter.default
  }
  return next
}

function isCompatibleParameter(
  value: unknown,
  parameter: ArtworkDefinition['parameters'][string],
): value is StudyParameterValue {
  if (parameter.type === 'boolean') return typeof value === 'boolean'
  if (parameter.type === 'string') return typeof value === 'string'
  if (parameter.type === 'color') {
    return typeof value === 'string' && isColor(value) && (!parameter.pattern || new RegExp(parameter.pattern).test(value))
  }
  if (parameter.type !== 'number' && parameter.type !== 'integer') return false
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= parameter.minimum && value <= parameter.maximum
}

export function validateScene(scene: unknown): asserts scene is Scene {
  if (!scene || typeof scene !== 'object') throw new ArtworkEvaluationError('Artwork did not return a scene')
  let candidate = scene as Partial<Scene>
  if (!Number.isFinite(candidate.width) || !Number.isFinite(candidate.height)) {
    throw new ArtworkEvaluationError('Scene dimensions must be finite')
  }
  if (!Array.isArray(candidate.points) || !Array.isArray(candidate.rectangles) ||
      !Array.isArray(candidate.paths) || !Array.isArray(candidate.strokes) ||
      !Array.isArray(candidate.polygons) || !Array.isArray(candidate.effects)) {
    throw new ArtworkEvaluationError('Scene mark and effect collections must be arrays')
  }
  for (let [index, point] of candidate.points.entries()) {
    if (!Number.isFinite(point.position.x) || !Number.isFinite(point.position.y) || !Number.isFinite(point.radius) || !Number.isFinite(point.softness)) {
      throw new ArtworkEvaluationError(`Point at index ${index} contains a non-finite value`)
    }
  }
  for (let [index, mark] of candidate.strokes.entries()) {
    if (mark.points.length !== mark.widths.length || mark.points.length !== mark.colors.length) {
      throw new ArtworkEvaluationError(`Stroke at index ${index} must have matching points, widths, and colors lengths`)
    }
    for (let point of mark.points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        throw new ArtworkEvaluationError(`Stroke at index ${index} contains a non-finite point`)
      }
    }
  }
  for (let [index, mark] of candidate.polygons.entries()) {
    if (mark.points.length < 3) throw new ArtworkEvaluationError(`Polygon at index ${index} needs at least three points`)
  }
}

function disposeRunning(running: RunningArtwork): void {
  running.controller.abort()
  try {
    running.instance.dispose?.()
  } finally {
    running.module.dispose()
  }
}

class ArtworkContractError extends TypeError {}
class ArtworkEvaluationError extends Error {}

function classifyError(error: unknown): RuntimeDiagnosticKind {
  if (error instanceof ArtworkContractError) return 'contract'
  if (error instanceof ArtworkEvaluationError) return 'evaluation'
  return 'load'
}

function serializeDiagnostic(
  error: unknown,
  request: Pick<LoadSourceRequest, 'revision' | 'filename'>,
  kind: RuntimeDiagnosticKind,
): RuntimeDiagnostic {
  let value = error instanceof Error ? error : new Error(String(error))
  return {
    kind,
    message: value.message,
    revision: request.revision,
    filename: request.filename,
    stack: value.stack,
  }
}
