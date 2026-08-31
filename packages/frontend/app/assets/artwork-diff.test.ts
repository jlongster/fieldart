import { describe, expect, test } from 'bun:test'

import { artworkPatch } from './artwork-diff.ts'

describe('artwork edit patches', () => {
  test('generates a compact unified patch', () => {
    let result = artworkPatch('artwork.js', 'one\ntwo\nthree\n', 'one\nchanged\nthree\n')
    expect(result.patch).toContain('--- artwork.js')
    expect(result.patch).toContain('+++ artwork.js')
    expect(result.patch).toContain('-two')
    expect(result.patch).toContain('+changed')
    expect(result).toMatchObject({ additions: 1, deletions: 1 })
  })

  test('preserves whitespace-only changes', () => {
    let result = artworkPatch('artwork.js', 'line\n  value\nend', 'line\n    value\nend')
    expect(result.patch).toContain('-  value')
    expect(result.patch).toContain('+    value')
  })
})
