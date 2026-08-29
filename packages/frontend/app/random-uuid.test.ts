import { describe, expect, test } from 'bun:test'
import { randomUUID } from './random-uuid.ts'

describe('randomUUID', () => {
  test('falls back to a v4 UUID when randomUUID is unavailable', () => {
    let source = { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xab) } as Crypto
    expect(randomUUID(source)).toBe('abababab-abab-4bab-abab-abababababab')
  })
})
