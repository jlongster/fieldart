import { describe, expect, test } from 'bun:test'

import { blankStudySource } from './builtin-study-sources.ts'
import { decodeSource, encodeSource } from './source-codec.ts'

describe('source URL codec', () => {
  test('round trips the blank source losslessly', () => {
    expect(decodeSource(encodeSource(blankStudySource))).toBe(blankStudySource)
  })

  test('substantially shortens realistic source payloads', () => {
    // Real artwork sources are long and repetitive; the tiny blank study alone
    // does not compress, so measure a realistically sized source.
    let source = blankStudySource.repeat(8)
    expect(encodeSource(source).length).toBeLessThan(source.length * 0.6)
  })

  test('treats unprefixed values as raw source', () => {
    expect(decodeSource('export default {}')).toBe('export default {}')
  })
})
