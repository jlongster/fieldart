import { afterEach, describe, expect, mock, test } from 'bun:test'

import { abortArtworkSession, createArtworkSession, requestArtworkEdit } from './artwork-prompt.ts'

const originalFetch = globalThis.fetch

afterEach(() => { globalThis.fetch = originalFetch })

describe('artwork prompting', () => {
  test('sends only the session and user request', async () => {
    let called: { url?: string; init?: RequestInit } = {}
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      called = { url: String(url), init }
      return Response.json({ sessionID: 'ses_test' })
    }) as unknown as typeof fetch

    let source = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'current', parameters: {}, create() { return scene() } })`
    expect(await requestArtworkEdit({
      instruction: 'Make it blue', source, userID: 'test-user', sessionID: 'ses_test',
    })).toEqual({ sessionID: 'ses_test' })
    expect(called.url).toBe('http://localhost:8787/api/opencode/prompt')
    expect(called.init?.method).toBe('POST')
    expect(new Headers(called.init?.headers).get('x-fieldart-user')).toBe('test-user')
    let body = JSON.parse(String(called.init?.body))
    expect(body.sessionID).toBe('ses_test')
    expect(body.text).toBe('Make it blue')
    expect(Object.keys(body).sort()).toEqual(['sessionID', 'text'])
    expect(String(called.init?.body)).not.toContain(source)
  })

  test('surfaces backend error messages', async () => {
    globalThis.fetch = mock(async () => Response.json({ error: { message: 'Model unavailable' } }, { status: 502 })) as unknown as typeof fetch
    await expect(requestArtworkEdit({
      instruction: 'Change it', source: 'source', userID: 'test-user', sessionID: 'ses_test',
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
