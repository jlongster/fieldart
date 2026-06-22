import { afterEach, describe, expect, mock, test } from 'bun:test'

import { abortArtworkSession, createArtworkSession, extractArtworkInstructions, requestArtworkEdit } from './artwork-prompt.ts'

const originalFetch = globalThis.fetch

afterEach(() => { globalThis.fetch = originalFetch })

describe('artwork prompting', () => {
  test('requests a complete replacement using API guidance and current source', async () => {
    let replacement = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'changed', parameters: {}, create() { return scene() } })`
    let called: { url?: string; init?: RequestInit } = {}
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      called = { url: String(url), init }
      return Response.json({ sessionID: 'ses_test', messages: [{ type: 'assistant', content: [{ type: 'text', text: JSON.stringify({ source: replacement, parameters: { density: 4 } }) }] }] })
    }) as unknown as typeof fetch

    let source = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'current', parameters: {}, create() { return scene() } })`
    expect(await requestArtworkEdit({
      instruction: 'Make it blue', source, parameters: { density: 2 }, parameterDefinitions: { density: { type: 'number' } },
      userID: 'test-user', sessionID: 'ses_test',
    })).toEqual({ instructions: { source: replacement, parameters: { density: 4 } }, sessionID: 'ses_test' })
    expect(called.url).toBe('http://localhost:8787/api/opencode/prompt')
    expect(called.init?.method).toBe('POST')
    expect(new Headers(called.init?.headers).get('x-fieldart-user')).toBe('test-user')
    let body = JSON.parse(String(called.init?.body))
    let prompt = body.text
    expect(body.sessionID).toBe('ses_test')
    expect(prompt).toContain('Make it blue')
    expect(prompt).toContain(source)
    expect(prompt).toContain('"density": 2')
    expect(prompt).toContain('"parameters": {"parameterName": value}')
    expect(prompt).toContain('Do not ask follow-up questions')
    expect(prompt).toContain('@fieldnote/art TYPESCRIPT API DEFINITION')
    expect(prompt).toContain('wave: (amplitude?: NumberSignal, frequency?: NumberSignal, phase?: NumberSignal) => ParametricLine')
    expect(prompt).toContain('export declare function roundBrush(options?: BrushOptions): Brush')
  })

  test('parses source-only, parameter-only, and combined instructions', () => {
    let source = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'next', parameters: {}, create() { return scene() } })`
    expect(extractArtworkInstructions(JSON.stringify({ source, parameters: {} }))).toEqual({ source, parameters: {} })
    expect(extractArtworkInstructions(JSON.stringify({ source: null, parameters: { density: 4, dark: true } }))).toEqual({ parameters: { density: 4, dark: true } })
    expect(extractArtworkInstructions(JSON.stringify({ source, parameters: { density: 4 } }))).toEqual({ source, parameters: { density: 4 } })
  })

  test('rejects prose and invalid or empty instructions', () => {
    expect(() => extractArtworkInstructions('I changed the artwork.')).toThrow('invalid JSON')
    expect(() => extractArtworkInstructions(JSON.stringify({ source: `import { scene } from '@fieldnote/art'\nscene()`, parameters: {} }))).toThrow('incomplete artwork module')
    expect(() => extractArtworkInstructions(JSON.stringify({ source: null, parameters: {} }))).toThrow('no artwork changes')
    expect(() => extractArtworkInstructions(JSON.stringify({ source: null, parameters: { density: null } }))).toThrow('must be a string, number, or boolean')
  })

  test('surfaces backend error messages', async () => {
    globalThis.fetch = mock(async () => Response.json({ error: { message: 'Model unavailable' } }, { status: 502 })) as unknown as typeof fetch
    await expect(requestArtworkEdit({
      instruction: 'Change it', source: 'source', parameters: {}, parameterDefinitions: {}, userID: 'test-user', sessionID: 'ses_test',
    })).rejects.toThrow('Model unavailable')
  })

  test('creates and aborts sessions through their dedicated endpoints', async () => {
    let calls: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      if (String(url).endsWith('/api/opencode/session')) return Response.json({ sessionID: 'ses_created' }, { status: 201 })
      return Response.json({ aborted: true, sessionID: 'ses_created' }, { status: 202 })
    }) as unknown as typeof fetch

    expect(await createArtworkSession({ userID: 'test-user' })).toBe('ses_created')
    await abortArtworkSession({ sessionID: 'ses_created', userID: 'test-user' })
    expect(calls.map((call) => call.url)).toEqual([
      'http://localhost:8787/api/opencode/session',
      'http://localhost:8787/api/opencode/session/ses_created/abort',
    ])
    expect(calls.every((call) => call.init?.method === 'POST')).toBe(true)
    expect(calls.every((call) => new Headers(call.init?.headers).get('x-fieldart-user') === 'test-user')).toBe(true)
  })
})
