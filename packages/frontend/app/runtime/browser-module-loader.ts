import type { ArtworkModuleLoader } from './runtime.ts'

export const loadBrowserArtworkModule: ArtworkModuleLoader = async (request) => {
  let blob = new Blob([request.source], { type: 'text/javascript' })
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
