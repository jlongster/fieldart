import { describe, expect, test } from 'bun:test'

import { resolvePublicArtImport } from './generated-artwork.ts'

describe('generated artwork imports', () => {
  test('rewrites the public Fieldnote module', () => {
    let source = "import { art, defineArtwork } from '@fieldnote/art'\nexport default defineArtwork({})"
    let resolved = resolvePublicArtImport(source)

    expect(resolved).not.toContain("'@fieldnote/art'")
    expect(resolved).toContain('/app/generative/public.ts')
  })

  test('rejects internal and dynamic imports', () => {
    expect(() => resolvePublicArtImport("import { art } from '../generative/art.ts'"))
      .toThrow('Unsupported import')
    expect(() => resolvePublicArtImport("import('@fieldnote/art')"))
      .toThrow('must import')
  })
})
