import { describe, expect, test } from 'bun:test'

import { blankStudySource } from '../../frontend/app/assets/builtin-study-sources.ts'
import { EvalExecutor } from '../src/executor.ts'

describe('EvalExecutor', () => {
  test('applies valid edits and rejects invalid ones with the current source', async () => {
    let executor = new EvalExecutor(blankStudySource)
    await executor.initialize()

    let good = await executor.executeTool({
      type: 'edit',
      path: 'artwork.ts',
      oldString: "background: 'oklch(94.57% 0.0259 92.40)'",
      newString: "background: 'oklch(100% 0 0)'",
    })
    expect(good.ok).toBe(true)
    expect(executor.source).toContain('oklch(100% 0 0)')

    let missing = await executor.executeTool({ type: 'edit', path: 'artwork.ts', oldString: 'nope', newString: 'x' })
    expect(missing.ok).toBe(false)
    expect(missing.source).toBe(executor.source)

    let broken = await executor.executeTool({ type: 'write', path: 'artwork.ts', content: 'export default 42' })
    expect(broken.ok).toBe(false)
    expect(String(broken.error)).toContain('failed validation')
    expect(executor.source).toContain('defineArtwork')
  })

  test('rejects unknown parameters and applies known ones', async () => {
    let executor = new EvalExecutor(blankStudySource)
    await executor.initialize()
    let unknown = await executor.executeTool({ type: 'set_parameters', changes: { nope: 1 } })
    expect(unknown.ok).toBe(false)
    expect(String(unknown.error)).toContain('Unknown artwork parameter')
  })
})
