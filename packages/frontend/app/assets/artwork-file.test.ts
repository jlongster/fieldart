import { describe, expect, test } from 'bun:test'

import { applyArtworkFileRequest } from './artwork-file.ts'

describe('artwork file tools', () => {
  test('reads and writes the single artwork file', () => {
    expect(applyArtworkFileRequest('source', { type: 'read', path: 'artwork.js' })).toEqual({ content: 'source' })
    expect(applyArtworkFileRequest('before', { type: 'write', path: 'artwork.js', content: 'after' })).toEqual({ source: 'after' })
  })

  test('applies exact and replace-all edits', () => {
    expect(applyArtworkFileRequest('red blue', { type: 'edit', path: 'artwork.js', oldString: 'red', newString: 'green' })).toEqual({ source: 'green blue' })
    expect(applyArtworkFileRequest('red red', { type: 'edit', path: 'artwork.js', oldString: 'red', newString: 'green', replaceAll: true })).toEqual({ source: 'green green' })
  })

  test('rejects missing and ambiguous edits', () => {
    expect(() => applyArtworkFileRequest('blue', { type: 'edit', path: 'artwork.js', oldString: 'red', newString: 'green' })).toThrow('not found')
    expect(() => applyArtworkFileRequest('red red', { type: 'edit', path: 'artwork.js', oldString: 'red', newString: 'green' })).toThrow('multiple times')
  })
})
