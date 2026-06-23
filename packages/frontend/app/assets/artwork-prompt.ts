export const artworkBackendURL = 'http://localhost:8787'

interface PromptResponse {
  sessionID?: unknown
  messages?: unknown
  error?: unknown
}

export async function requestArtworkEdit(input: {
  instruction: string
  source: string
  userID: string
  sessionID: string
  signal?: AbortSignal
}) {
  let startedAt = performance.now()
  console.info('[Fieldnote prompt] Sending request', {
    endpoint: `${artworkBackendURL}/api/opencode/prompt`,
    instruction: input.instruction,
    sessionID: input.sessionID,
    currentSourceLength: input.source.length,
    promptLength: input.instruction.length,
  })
  let response = await fetch(`${artworkBackendURL}/api/opencode/prompt`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-fieldart-user': input.userID,
    },
    body: JSON.stringify({ text: input.instruction, sessionID: input.sessionID }),
    signal: input.signal,
  })
  console.info('[Fieldnote prompt] Response received', {
    status: response.status,
    statusText: response.statusText,
    ok: response.ok,
    elapsedMs: Math.round(performance.now() - startedAt),
  })
  let result = await response.json().catch(() => undefined) as PromptResponse | undefined
  if (!response.ok) {
    let message = responseError(result) || `Artwork generation failed (${response.status})`
    console.error('[Fieldnote prompt] Backend request failed', { message, response: result })
    throw new Error(message)
  }
  if (typeof result?.sessionID !== 'string' || result.sessionID.length === 0) {
    console.error('[Fieldnote prompt] Backend response contained no session ID', { response: result })
    throw new Error('The backend did not return a session ID')
  }
  if (result.sessionID !== input.sessionID) {
    console.error('[Fieldnote prompt] Backend returned an unexpected session ID', { expected: input.sessionID, received: result.sessionID })
    throw new Error('The backend returned an unexpected session ID')
  }
  return { sessionID: result.sessionID }
}

export async function createArtworkSession(input: { userID: string; signal?: AbortSignal }) {
  let endpoint = `${artworkBackendURL}/api/opencode/session`
  console.info('[Fieldnote prompt] Creating session', { endpoint })
  let response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'x-fieldart-user': input.userID },
    signal: input.signal,
  })
  let result = await response.json().catch(() => undefined)
  if (!response.ok) {
    let message = responseError(isRecord(result) ? result : undefined) || `Session creation failed (${response.status})`
    console.error('[Fieldnote prompt] Session creation failed', { message, response: result })
    throw new Error(message)
  }
  if (!isRecord(result) || typeof result.sessionID !== 'string' || result.sessionID.length === 0) {
    console.error('[Fieldnote prompt] Session response contained no session ID', { response: result })
    throw new Error('The backend did not return a session ID')
  }
  console.info('[Fieldnote prompt] Session created', { sessionID: result.sessionID })
  return result.sessionID
}

export async function abortArtworkSession(input: { sessionID: string; userID: string }) {
  let endpoint = `${artworkBackendURL}/api/opencode/session/${encodeURIComponent(input.sessionID)}/abort`
  console.info('[Fieldnote prompt] Sending server abort', { endpoint, sessionID: input.sessionID })
  let response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'x-fieldart-user': input.userID },
  })
  let result = await response.json().catch(() => undefined)
  if (!response.ok) {
    let message = responseError(isRecord(result) ? result : undefined) || `Session abort failed (${response.status})`
    console.error('[Fieldnote prompt] Server abort failed', { sessionID: input.sessionID, message, response: result })
    throw new Error(message)
  }
  console.info('[Fieldnote prompt] Server session aborted', { sessionID: input.sessionID, response: result })
  return result
}

function responseError(result: PromptResponse | undefined) {
  if (typeof result?.error === 'string') return result.error
  if (isRecord(result?.error) && typeof result.error.message === 'string') return result.error.message
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
