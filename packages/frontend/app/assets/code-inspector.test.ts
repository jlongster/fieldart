import { describe, expect, test } from 'bun:test'

import { formatArtworkSource, selectionContext } from './code-inspector.ts'

describe('code inspector', () => {
  test('formats artwork modules at print width 80', async () => {
    let formatted = await formatArtworkSource("import {art,defineArtwork} from '@fieldnote/art';export default defineArtwork({id:'x',parameters:{},create(){return art().paper('#fff').build()}})")
    expect(formatted).toContain("import { art, defineArtwork } from '@fieldnote/art'")
    expect(formatted).not.toContain(';')
    expect(Math.max(...formatted.split('\n').map((line) => line.length))).toBeLessThanOrEqual(80)
  })

  test('builds selected and surrounding agent context', () => {
    let context = selectionContext({
      studyName: 'Test',
      source: 'one\ntwo\nthree\nfour\nfive',
      selection: { startLine: 3, endLine: 3, text: 'three' },
      url: 'http://fieldnote.test/?source=d1.x',
    })
    expect(context).toContain('Selected lines: 3-3')
    expect(context).toContain('three')
    expect(context).toContain('   1 | one')
    expect(context).toContain('Study URL: http://fieldnote.test')
  })
})
