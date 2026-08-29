import type { Scene } from '../generative/types.ts'
import { ArtworkRuntime, type LoadResult } from '../runtime/runtime.ts'
import { loadBrowserArtworkModule } from '../runtime/browser-module-loader.ts'
import * as PublicArt from '../generative/public.ts'

const publicArtGlobal = '__fieldnotePublicArt'
Object.assign(globalThis, { [publicArtGlobal]: PublicArt })
const publicArtModuleUrl = URL.createObjectURL(new Blob([
  Object.keys(PublicArt)
    .map((name) => `export const ${name} = globalThis.${publicArtGlobal}[${JSON.stringify(name)}]`)
    .join('\n'),
], { type: 'text/javascript' }))

export class GeneratedArtwork {
  private revision = 0
  private readonly runtime = new ArtworkRuntime({
    loadModule: async (request) => loadBrowserArtworkModule({
      ...request,
      source: resolvePublicArtImport(request.source),
    }),
  })

  async load(source: string): Promise<LoadResult> {
    this.revision++
    return this.runtime.loadSource({
      source,
      revision: this.revision,
      filename: `generated-artwork-${this.revision}.js`,
    })
  }

  setParameters(values: Record<string, unknown>): Scene {
    return this.runtime.setParameters(values)
  }

  newSeed(): Scene {
    return this.runtime.restart({ preserveSeed: false })
  }

  getParameters() {
    return this.runtime.getParameters()
  }

  getDefinition() {
    return this.runtime.getDefinition()
  }

  dispose(): void {
    this.runtime.dispose()
  }
}

export function resolvePublicArtImport(source: string): string {
  let imports = [...source.matchAll(/(?:import|export)\s+(?:[^'";]+?\s+from\s+)?['"]([^'"]+)['"]/g)]
  let unsupported = imports.map((match) => match[1]).filter((specifier) => specifier !== '@fieldnote/art')
  if (unsupported.length) throw new TypeError(`Unsupported import: ${unsupported[0]}`)
  if (!imports.some((match) => match[1] === '@fieldnote/art')) {
    throw new TypeError("Generated source must import from '@fieldnote/art'")
  }
  if (/\bimport\s*\(/.test(source)) throw new TypeError('Dynamic imports are not supported')
  return source.replaceAll(/(['"])@fieldnote\/art\1/g, JSON.stringify(publicArtModuleUrl))
}
