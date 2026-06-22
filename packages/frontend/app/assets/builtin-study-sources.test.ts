import { describe, expect, test } from 'bun:test'

import { builtinStudySources, builtinStudyUrl } from './builtin-study-sources.ts'
import { decodeSource } from './source-codec.ts'

describe('URL-native built-in studies', () => {
  test('encodes complete source directly into each canonical URL', () => {
    expect(builtinStudySources).toHaveLength(3)
    for (let study of builtinStudySources) {
      let url = new URL(builtinStudyUrl(study, 'http://localhost:4009'))
      expect(decodeSource(url.searchParams.get('source')!)).toBe(study.source)
      expect(url.searchParams.get('name')).toBe(study.title)
      expect(study.source).toContain(`id:'${study.id}'`)
      expect(study.source).toContain("from '@fieldnote/art'")
    }
  })
})
