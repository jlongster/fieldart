export interface ToolCall {
  id: string
  name: string
  arguments: unknown
}

export interface ModelUsage {
  promptTokens: number
  completionTokens: number
  cachedTokens: number
}

export interface ModelResult {
  text: string
  /** Model thinking, when the model exposes it. Display-only; never replayed. */
  reasoning: string
  toolCalls: ToolCall[]
  usage?: ModelUsage
}

export type ModelDelta = (delta: string, channel: "text" | "reasoning") => void

/**
 * Parse a complete (non-streamed) Workers AI text-generation result in either
 * the OpenAI chat.completion shape (gpt-oss models) or the simplified Workers
 * AI shape (llama and similar models).
 */
export function parseModelResult(result: unknown): ModelResult {
  if (!isRecord(result)) throw new Error("The model returned an invalid response")
  if (Array.isArray(result.choices) && isRecord(result.choices[0]) && isRecord(result.choices[0].message)) {
    let message = result.choices[0].message
    return {
      text: typeof message.content === "string" ? message.content : "",
      reasoning: reasoningText(message),
      toolCalls: normalizeToolCalls(message.tool_calls),
      usage: parseUsage(result.usage),
    }
  }
  return {
    text: typeof result.response === "string" ? result.response : "",
    reasoning: "",
    toolCalls: normalizeToolCalls(result.tool_calls),
    usage: parseUsage(result.usage),
  }
}

function parseUsage(value: unknown): ModelUsage | undefined {
  if (!isRecord(value)) return undefined
  let details = isRecord(value.prompt_tokens_details) ? value.prompt_tokens_details : {}
  return {
    promptTokens: typeof value.prompt_tokens === "number" ? value.prompt_tokens : 0,
    completionTokens: typeof value.completion_tokens === "number" ? value.completion_tokens : 0,
    cachedTokens: typeof details.cached_tokens === "number"
      ? details.cached_tokens
      // DeepSeek reports cache hits with its own field name.
      : typeof value.prompt_cache_hit_tokens === "number" ? value.prompt_cache_hit_tokens : 0,
  }
}

function reasoningText(value: Record<string, unknown>): string {
  if (typeof value.reasoning_content === "string") return value.reasoning_content
  if (typeof value.reasoning === "string") return value.reasoning
  return ""
}

/**
 * Consume a Workers AI SSE stream and assemble the final result, reporting
 * text deltas as they arrive. Handles OpenAI chat chunk deltas and the
 * simplified per-chunk `response` shape.
 *
 * An aborted signal cancels the underlying stream immediately — including
 * while blocked waiting for the next chunk — which also aborts the inference
 * upstream. The partial result assembled so far is returned.
 */
export async function readModelStream(stream: ReadableStream<Uint8Array>, onDelta: ModelDelta, signal?: AbortSignal): Promise<ModelResult> {
  let decoder = new TextDecoder()
  let buffered = ""
  let text = ""
  let reasoning = ""
  let usage: ModelUsage | undefined
  let partials = new Map<number, { id?: string; name?: string; arguments: string }>()
  let nextIndex = 0

  let consume = (data: string) => {
    if (data === "[DONE]") return
    let chunk: unknown
    try {
      chunk = JSON.parse(data)
    } catch {
      return
    }
    if (!isRecord(chunk)) return
    if (chunk.usage) usage = parseUsage(chunk.usage) ?? usage
    if (typeof chunk.response === "string" && chunk.response.length > 0) {
      text += chunk.response
      onDelta(chunk.response, "text")
    }
    let choice = Array.isArray(chunk.choices) && isRecord(chunk.choices[0]) ? chunk.choices[0] : undefined
    let delta = choice && isRecord(choice.delta) ? choice.delta : undefined
    if (!delta) return
    if (typeof delta.content === "string" && delta.content.length > 0) {
      text += delta.content
      onDelta(delta.content, "text")
    }
    let thought = reasoningText(delta)
    if (thought.length > 0) {
      reasoning += thought
      onDelta(thought, "reasoning")
    }
    if (!Array.isArray(delta.tool_calls)) return
    for (let item of delta.tool_calls) {
      if (!isRecord(item)) continue
      let index = typeof item.index === "number" ? item.index : nextIndex
      let partial = partials.get(index)
      if (!partial) {
        partial = { arguments: "" }
        partials.set(index, partial)
        nextIndex = Math.max(nextIndex, index + 1)
      }
      let fn = isRecord(item.function) ? item.function : item
      if (typeof item.id === "string" && item.id.length > 0) partial.id = item.id
      if (typeof fn.name === "string" && fn.name.length > 0) partial.name = fn.name
      if (typeof fn.arguments === "string") partial.arguments += fn.arguments
    }
  }

  let reader = stream.getReader()
  let cancel = () => {
    reader.cancel().catch(() => {})
  }
  if (signal?.aborted) cancel()
  signal?.addEventListener("abort", cancel, { once: true })
  try {
    while (true) {
      if (signal?.aborted) break
      let { done, value } = await reader.read()
      if (value) buffered += decoder.decode(value, { stream: true })
      let boundary
      while ((boundary = buffered.indexOf("\n\n")) !== -1) {
        let event = buffered.slice(0, boundary)
        buffered = buffered.slice(boundary + 2)
        for (let line of event.split("\n")) {
          if (line.startsWith("data:")) consume(line.slice(5).trim())
        }
      }
      if (done) break
    }
  } finally {
    signal?.removeEventListener("abort", cancel)
    reader.releaseLock()
  }

  let toolCalls: ToolCall[] = []
  for (let [index, partial] of [...partials.entries()].sort((a, b) => a[0] - b[0])) {
    if (!partial.name) continue
    toolCalls.push({
      id: partial.id && partial.id.length > 0 ? partial.id : `call_stream_${index}`,
      name: partial.name,
      arguments: partial.arguments,
    })
  }
  return { text, reasoning, toolCalls, usage }
}

/** Accept tool calls in either the OpenAI shape or the legacy Workers AI shape. */
export function normalizeToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return []
  let calls: ToolCall[] = []
  for (let [index, item] of value.entries()) {
    if (!isRecord(item)) continue
    let fn = isRecord(item.function) ? item.function : item
    if (typeof fn.name !== "string") continue
    calls.push({
      id: typeof item.id === "string" && item.id.length > 0 ? item.id : `call_${index}_${crypto.randomUUID().slice(0, 8)}`,
      name: fn.name,
      arguments: fn.arguments,
    })
  }
  return calls
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
