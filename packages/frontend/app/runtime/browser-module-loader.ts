import type { ArtworkModuleLoader } from './runtime.ts'

/**
 * Erase TypeScript syntax (type annotations, as-casts, generics, interfaces).
 * The artwork is presented to the model as plain JavaScript, but TS reflexes
 * slip in anyway; stripping makes those writes valid instead of failed.
 * Transform errors fall back to the raw source so genuine syntax problems
 * surface as ordinary V8 messages.
 */
export async function stripTypes(source: string): Promise<string> {
  try {
    let { transform } = await import('sucrase')
    return transform(source, { transforms: ['typescript'] }).code
  } catch {
    return source
  }
}

export const loadBrowserArtworkModule: ArtworkModuleLoader = async (request) => {
  let blob = new Blob([await stripTypes(request.source)], { type: 'text/javascript' })
  let url = URL.createObjectURL(blob)
  try {
    let module = await import(/* @vite-ignore */ `${url}#fieldnote-revision=${request.revision}`)
    return {
      module,
      dispose: () => URL.revokeObjectURL(url),
    }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}
