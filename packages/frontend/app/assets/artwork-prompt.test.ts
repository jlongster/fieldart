import { afterEach, describe, expect, mock, test } from 'bun:test'

import { abortArtworkSession, createArtworkSession, requestArtworkEdit } from './artwork-prompt.ts'

const originalFetch = globalThis.fetch

afterEach(() => { globalThis.fetch = originalFetch })

describe('artwork prompting', () => {
  test('sends the prompt with the current source, parameters, and dirty flags', async () => {
    let called: { url?: string; init?: RequestInit } = {}
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      called = { url: String(url), init }
      return Response.json({ sessionID: 'ses_test' })
    }) as unknown as typeof fetch

    let source = `import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'current', parameters: {}, create() { return scene() } })`
    expect(await requestArtworkEdit({
      instruction: 'Make it blue', source, parameters: { barCount: 12 }, sourceEdited: true, parametersEdited: false, sessionID: 'ses_test',
    })).toEqual({ sessionID: 'ses_test' })
    expect(called.url).toBe('http://localhost:8787/api/prompt')
    expect(called.init?.method).toBe('POST')
    let body = JSON.parse(String(called.init?.body))
    expect(body.sessionID).toBe('ses_test')
    expect(body.text).toBe('Make it blue')
    expect(body.source).toBe(source)
    expect(body.parameters).toEqual({ barCount: 12 })
    expect(body.sourceEdited).toBe(true)
    expect(body.parametersEdited).toBe(false)
    expect(Object.keys(body).sort()).toEqual(['parameters', 'parametersEdited', 'sessionID', 'source', 'sourceEdited', 'text'])
  })

  test('surfaces backend error messages', async () => {
    globalThis.fetch = mock(async () => Response.json({ error: { message: 'Model unavailable' } }, { status: 502 })) as unknown as typeof fetch
    await expect(requestArtworkEdit({
      instruction: 'Change it', source: 'source', parameters: {}, sourceEdited: false, parametersEdited: false, sessionID: 'ses_test',
    })).rejects.toThrow('Model unavailable')
  })

  test('creates and aborts sessions through their dedicated endpoints', async () => {
    let calls: Array<{ url: string; init?: RequestInit }> = []
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      if (String(url).endsWith('/api/session')) return Response.json({ sessionID: 'ses_created' }, { status: 201 })
      return Response.json({ aborted: true, sessionID: 'ses_created' }, { status: 202 })
    }) as unknown as typeof fetch

    expect(await createArtworkSession()).toBe('ses_created')
    await abortArtworkSession({ sessionID: 'ses_created' })
    expect(calls.map((call) => call.url)).toEqual([
      'http://localhost:8787/api/session',
      'http://localhost:8787/api/session/ses_created/abort',
    ])
    expect(calls.every((call) => call.init?.method === 'POST')).toBe(true)
  })
})
