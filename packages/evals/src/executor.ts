import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { applyArtworkFileRequest } from '../../frontend/app/assets/artwork-file.ts'
import { artworkPatch } from '../../frontend/app/assets/artwork-diff.ts'
import { ArtworkRuntime } from '../../frontend/app/runtime/runtime.ts'
import { coercePromptParameter, validatePromptParameter } from '../../frontend/app/study-definition.ts'
import type { ToolOutcome, ToolRequest } from '../../worker/src/tools.ts'

const artModulePath = path.resolve(import.meta.dir, '../../frontend/app/generative/public.ts')
const tmpDir = path.resolve(import.meta.dir, '../tmp')
let moduleCounter = 0

/**
 * Headless artwork executor for evals: applies edit/write/set_parameters the
 * way the browser does, and validates by loading the module and constructing
 * the scene with the real frontend runtime (everything except WebGL render).
 */
export class EvalExecutor {
  source: string
  private revision = 0
  private readonly runtime: ArtworkRuntime

  constructor(source: string) {
    this.source = source
    mkdirSync(tmpDir, { recursive: true })
    this.runtime = new ArtworkRuntime({
      loadModule: async (request) => {
        let file = path.join(tmpDir, `eval-${process.pid}-${moduleCounter++}.ts`)
        await Bun.write(file, rewriteImports(request.source))
        let module = (await import(file)) as { default?: unknown }
        return { module, dispose() {} }
      },
      seed: 'fieldart-eval',
    })
  }

  /** Load the initial source. Throws if the fixture itself is invalid. */
  async initialize() {
    let result = await this.runtime.loadSource({ source: this.source, revision: ++this.revision })
    if (!result.accepted) throw new Error(`Fixture source rejected: ${result.diagnostic?.message}`)
  }

  get parameters(): Record<string, string | number | boolean> {
    return { ...(this.runtime.getParameters() ?? {}) }
  }

  async executeTool(request: ToolRequest): Promise<ToolOutcome> {
    try {
      if (request.type === 'screenshot') {
        return { ok: false, error: 'Screenshots are not available in this environment' }
      }
      if (request.type === 'set_parameters') {
        let definitions = this.runtime.getDefinition()?.parameters ?? {}
        let coerced: Record<string, string | number | boolean> = {}
        for (let [key, value] of Object.entries(request.changes)) {
          let next = coercePromptParameter(value, definitions[key])
          validatePromptParameter(key, next, definitions[key])
          coerced[key] = next
        }
        this.runtime.setParameters(coerced)
        return { ok: true, result: { message: 'Parameters updated', parameters: this.parameters } }
      }
      let applied = applyArtworkFileRequest(this.source, request)
      if ('content' in applied) throw new Error('read is not supported')
      let result = await this.runtime.loadSource({ source: applied.source, revision: ++this.revision })
      if (!result.accepted) {
        return {
          ok: false,
          error: `artwork.ts failed validation: ${result.diagnostic?.message ?? 'unknown error'}`,
          source: this.source,
        }
      }
      let previous = this.source
      this.source = applied.source
      return request.type === 'edit'
        ? { ok: true, result: { message: 'Edited artwork.ts successfully', ...artworkPatch('artwork.ts', previous, this.source) } }
        : { ok: true, result: { message: 'Wrote artwork.ts successfully' } }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Artwork tool failed',
        source: this.source,
      }
    }
  }
}

function rewriteImports(source: string): string {
  return source.replaceAll("'@fieldnote/art'", `'${artModulePath}'`).replaceAll('"@fieldnote/art"', `'${artModulePath}'`)
}
