import artworkApiDefinition from './artwork-api.generated.d.ts?raw'

export const artworkBackendURL = 'http://localhost:8787'

export interface ArtworkInstructions {
  source?: string
  parameters: Record<string, string | number | boolean>
}

interface PromptResponse {
  sessionID?: unknown
  messages?: unknown
  error?: unknown
}

export async function requestArtworkEdit(input: {
  instruction: string
  source: string
  parameters: Record<string, string | number | boolean>
  parameterDefinitions: Record<string, unknown>
  userID: string
  sessionID: string
  signal?: AbortSignal
}) {
  let startedAt = performance.now()
  let prompt = editPrompt(input.instruction, input.source, input.parameters, input.parameterDefinitions)
  console.info('[Fieldnote prompt] Sending request', {
    endpoint: `${artworkBackendURL}/api/opencode/prompt`,
    instruction: input.instruction,
    sessionID: input.sessionID,
    currentSourceLength: input.source.length,
    promptLength: prompt.length,
  })
  let response = await fetch(`${artworkBackendURL}/api/opencode/prompt`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-fieldart-user': input.userID,
    },
    body: JSON.stringify({ text: prompt, sessionID: input.sessionID }),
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
  let text = assistantText(result)
  console.info('[Fieldnote prompt] Assistant response extracted', {
    sessionID: isRecord(result) && typeof result.sessionID === 'string' ? result.sessionID : undefined,
    response: result,
    assistantText: text,
  })
  if (!text) {
    console.error('[Fieldnote prompt] Assistant response contained no text')
    throw new Error('The model did not return artwork source')
  }
  let instructions = extractArtworkInstructions(text)
  console.info('[Fieldnote prompt] Artwork instructions extracted', {
    sourceLength: instructions.source?.length,
    source: instructions.source,
    parameters: instructions.parameters,
    elapsedMs: Math.round(performance.now() - startedAt),
  })
  return { instructions, sessionID: result.sessionID }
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

export function extractArtworkInstructions(text: string): ArtworkInstructions {
  let fenced = text.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1]
  let value: unknown
  try { value = JSON.parse((fenced ?? text).trim()) } catch { throw new Error('The model returned invalid JSON instructions') }
  if (!isRecord(value)) throw new Error('The model returned invalid artwork instructions')
  let source = value.source
  if (source !== undefined && source !== null && typeof source !== 'string') throw new Error('The source instruction must be a string or null')
  if (typeof source === 'string') validateArtworkSource(source)
  let parameters = value.parameters
  if (parameters === undefined || parameters === null) parameters = {}
  if (!isRecord(parameters)) throw new Error('The parameters instruction must be an object')
  let resolvedParameters: Record<string, string | number | boolean> = {}
  for (let [key, parameter] of Object.entries(parameters)) {
    if (typeof parameter !== 'string' && typeof parameter !== 'number' && typeof parameter !== 'boolean') {
      throw new Error(`Parameter ${key} must be a string, number, or boolean`)
    }
    resolvedParameters[key] = parameter
  }
  if (!source && Object.keys(resolvedParameters).length === 0) throw new Error('The model returned no artwork changes')
  return { ...(typeof source === 'string' ? { source } : {}), parameters: resolvedParameters }
}

function validateArtworkSource(source: string) {
  if (!source.includes("'@fieldnote/art'") && !source.includes('"@fieldnote/art"')) throw new Error('The model returned source without an @fieldnote/art import')
  if (!/export\s+default\s+defineArtwork\s*\(/.test(source)) throw new Error('The model returned an incomplete artwork module')
}

function editPrompt(
  instruction: string,
  source: string,
  parameters: Record<string, string | number | boolean>,
  parameterDefinitions: Record<string, unknown>,
) {
  return `Edit the current Fieldnote artwork to satisfy the user's request.

OUTPUT CONTRACT
- Do not ask follow-up questions. Make the best reasonable interpretation of the request.
- Return only one JSON instruction object. No prose, explanation, markdown, or code fences.
- The exact shape is: {"source": string | null, "parameters": {"parameterName": value}}.
- To change source code, set "source" to one complete replacement JavaScript module.
- To keep source code unchanged, set "source" to null.
- To change controls, put one or more complete parameter values in "parameters". Omit parameters that should stay unchanged.
- You may update source and multiple parameters in the same response. If new source defines new parameters, values in "parameters" apply after that source loads.
- Return at least one source or parameter change. Never return suggestions or questions.

SOURCE RULES
- Statically import only from '@fieldnote/art'. Never use dynamic import, browser APIs, network APIs, packages, or external assets.
- Default-export defineArtwork({ id, parameters, create(frame) }) or defineArtwork({ id, parameters, setup(frame) }).
- create/render must synchronously return a Scene. Keep rendering deterministic and reasonably fast.
- Preserve useful parameters and stable element IDs unless the request makes them obsolete.
- Use frame.seed and randomFor(seed, ...stableAddressParts) for randomness.
- World coordinates are isotropic and normally centered at { x: 0, y: 0 }. For coordinates from 0 through 1, frame around { x: 0.5, y: 0.5 }.

@fieldnote/art TYPESCRIPT API DEFINITION
\`\`\`ts
${artworkApiDefinition}
\`\`\`

USER REQUEST
${instruction}

CURRENT MODULE
\`\`\`js
${source}
\`\`\`

CURRENT PARAMETER DEFINITIONS
${JSON.stringify(parameterDefinitions, null, 2)}

CURRENT PARAMETER VALUES
${JSON.stringify(parameters, null, 2)}`
}

function assistantText(result: PromptResponse | undefined) {
  if (!Array.isArray(result?.messages)) return ''
  let assistant = result.messages.findLast((message) => isRecord(message) && message.type === 'assistant')
  if (!isRecord(assistant) || !Array.isArray(assistant.content)) return ''
  return assistant.content
    .filter((part): part is { type: 'text'; text: string } => isRecord(part) && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
}

function responseError(result: PromptResponse | undefined) {
  if (typeof result?.error === 'string') return result.error
  if (isRecord(result?.error) && typeof result.error.message === 'string') return result.error.message
  return ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
