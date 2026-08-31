import { describe, expect, test } from 'bun:test'

import { blankStudySource, blankStudyUrl } from './builtin-study-sources.ts'
import { decodeSource } from './source-codec.ts'

describe('URL-native blank study', () => {
  test('encodes the complete source directly into the canonical URL', () => {
    let url = new URL(blankStudyUrl('http://localhost:4009'))
    expect(decodeSource(url.searchParams.get('source')!)).toBe(blankStudySource)
    expect(url.searchParams.get('name')).toBe('Untitled study')
    expect(blankStudySource).toContain("from '@fieldnote/art'")
  })

  test('hardcodes no colors', () => {
    expect(blankStudySource).not.toMatch(/oklch|#[0-9a-fA-F]{3}/)
  })
})
