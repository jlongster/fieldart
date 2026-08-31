export type ArtworkFileRequest =
  | { type: 'read'; path: 'artwork.js' }
  | { type: 'edit'; path: 'artwork.js'; oldString: string; newString: string; replaceAll?: boolean }
  | { type: 'write'; path: 'artwork.js'; content: string }
  | { type: 'set_parameters'; changes: Record<string, string | number | boolean> }
  | { type: 'screenshot' }

export function applyArtworkFileRequest(source: string, request: ArtworkFileRequest) {
  if (request.type === 'set_parameters' || request.type === 'screenshot') throw new Error(`${request.type} does not apply to the source`)
  if (request.type === 'read') return { content: source }
  if (request.type === 'write') return { source: request.content }
  if (request.oldString === request.newString) throw new Error('oldString and newString must differ')
  let matches = source.split(request.oldString).length - 1
  if (matches === 0) throw new Error('oldString was not found in artwork.js. Copy it exactly from the current file contents.')
  if (matches > 1 && request.replaceAll !== true) throw new Error('oldString appears multiple times. Include more context or set replaceAll.')
  return { source: request.replaceAll === true ? source.replaceAll(request.oldString, request.newString) : source.replace(request.oldString, request.newString) }
}

export function parseArtworkFileRequest(value: Record<string, unknown>): ArtworkFileRequest {
  if (value.type === 'screenshot') return { type: 'screenshot' }
  if (value.type === 'set_parameters') {
    if (!isRecord(value.changes)) throw new Error('set_parameters requires a changes object')
    let changes: Record<string, string | number | boolean> = {}
    for (let [key, entry] of Object.entries(value.changes)) {
      if (typeof entry !== 'string' && typeof entry !== 'number' && typeof entry !== 'boolean') {
        throw new Error(`Parameter ${key} must be a string, number, or boolean`)
      }
      changes[key] = entry
    }
    return { type: 'set_parameters', changes }
  }
  // artwork.ts is tolerated so tool calls imitated from older session histories keep working.
  if (value.path !== 'artwork.js' && value.path !== 'artwork.ts') throw new Error('Only artwork.js is available')
  if (value.type === 'read') return { type: 'read', path: 'artwork.js' }
  if (value.type === 'write' && typeof value.content === 'string') return { type: 'write', path: 'artwork.js', content: value.content }
  if (value.type === 'edit' && typeof value.oldString === 'string' && typeof value.newString === 'string') {
    return { type: 'edit', path: 'artwork.js', oldString: value.oldString, newString: value.newString, ...(value.replaceAll === true ? { replaceAll: true } : {}) }
  }
  throw new Error('Invalid artwork file operation')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
