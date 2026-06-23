export type ArtworkFileRequest =
  | { type: 'read'; path: 'artwork.ts' }
  | { type: 'edit'; path: 'artwork.ts'; oldString: string; newString: string; replaceAll?: boolean }
  | { type: 'write'; path: 'artwork.ts'; content: string }

export function applyArtworkFileRequest(source: string, request: ArtworkFileRequest) {
  if (request.type === 'read') return { content: source }
  if (request.type === 'write') return { source: request.content }
  if (request.oldString === request.newString) throw new Error('oldString and newString must differ')
  let matches = source.split(request.oldString).length - 1
  if (matches === 0) throw new Error('oldString was not found in artwork.ts. Read the file and try again.')
  if (matches > 1 && request.replaceAll !== true) throw new Error('oldString appears multiple times. Include more context or set replaceAll.')
  return { source: request.replaceAll === true ? source.replaceAll(request.oldString, request.newString) : source.replace(request.oldString, request.newString) }
}

export function parseArtworkFileRequest(value: Record<string, unknown>): ArtworkFileRequest {
  if (value.path !== 'artwork.ts') throw new Error('Only artwork.ts is available')
  if (value.type === 'read') return { type: 'read', path: 'artwork.ts' }
  if (value.type === 'write' && typeof value.content === 'string') return { type: 'write', path: 'artwork.ts', content: value.content }
  if (value.type === 'edit' && typeof value.oldString === 'string' && typeof value.newString === 'string') {
    return { type: 'edit', path: 'artwork.ts', oldString: value.oldString, newString: value.newString, ...(value.replaceAll === true ? { replaceAll: true } : {}) }
  }
  throw new Error('Invalid artwork file operation')
}
