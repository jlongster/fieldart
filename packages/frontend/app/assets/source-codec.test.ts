import { describe, expect, test } from 'bun:test'

import { builtinStudySources } from './builtin-study-sources.ts'
import { decodeSource, encodeSource } from './source-codec.ts'

describe('source URL codec', () => {
  test('round trips every built-in source losslessly', () => {
    for (let study of builtinStudySources) {
      expect(decodeSource(encodeSource(study.source))).toBe(study.source)
    }
  })

  test('substantially shortens built-in source payloads', () => {
    for (let study of builtinStudySources) {
      expect(encodeSource(study.source).length).toBeLessThan(study.source.length * 0.6)
    }
  })

  test('treats unprefixed values as raw source', () => {
    expect(decodeSource('export default {}')).toBe('export default {}')
  })
})
