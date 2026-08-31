import { ensureJsonArguments, runAgent, type Message } from "./agent"
import type { Env } from "./env"
import { parseModelResult, readModelStream, type ModelDelta, type ModelResult } from "./model"
import { executeModel } from "./provider"
import { systemPrompt } from "./system-prompt"
import { artworkTools, type ToolOutcome, type ToolRequest } from "./tools"

const fileRequestTimeoutMs = 30_000

export interface PromptBody {
  text?: unknown
  source?: unknown
  parameters?: unknown
  sourceEdited?: unknown
  parametersEdited?: unknown
}

interface PendingFile {
  resolve: (outcome: ToolOutcome) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * One Durable Object per artwork conversation. It owns the durable event log,
 * the model message history, the event WebSockets, and the reverse tool RPC to
 * the browser that applies edits and parameter changes.
 *
 * Protocol: the first prompt of a session anchors the full artwork source in
 * history. The browser tracks user edits with a dirty flag and re-anchors by
 * sending the current source with the next prompt. Tool failures carry the
 * current source back to the model, so there is no read tool.
 */
export class ArtworkSession {
  private readonly state: DurableObjectState
  private readonly env: Env
  private readonly pendingFiles = new Map<string, PendingFile>()
  /**
   * Run ownership. Abort bumps the generation: the old run becomes a zombie
   * whose writes are suppressed and which exits at its next checkpoint, while
   * a new prompt may start immediately instead of waiting for the zombie's
   * in-flight model call to finish.
   */
  private generation = 0
  private runningGeneration: number | null = null
  /** Cancels the running generation's in-flight model stream on abort. */
  private runAbort: AbortController | null = null

  constructor(state: DurableObjectState, env: Env) {
    this.state = state
    this.env = env
    state.storage.sql.exec(
      `CREATE TABLE IF NOT EXISTS event (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL, type TEXT NOT NULL, properties TEXT NOT NULL);
       CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY AUTOINCREMENT, message TEXT NOT NULL)`,
    )
  }

  async fetch(request: Request): Promise<Response> {
    let url = new URL(request.url)
    let sessionID = url.searchParams.get("session") ?? ""
    if (!sessionID) return Response.json({ error: { message: "Missing session" } }, { status: 400 })
    if (url.pathname === "/events") return this.connect(request)
    if (url.pathname === "/prompt" && request.method === "POST") return this.prompt(request, sessionID)
    if (url.pathname === "/abort" && request.method === "POST") return this.abort(sessionID)
    if (url.pathname === "/tool" && request.method === "POST") return this.tool(request)
    return new Response("Not found", { status: 404 })
  }

  private connect(request: Request): Response {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 })
    }
    let pair = new WebSocketPair()
    this.state.acceptWebSocket(pair[1])
    for (let row of this.state.storage.sql.exec("SELECT id, type, properties FROM event ORDER BY seq")) {
      pair[1].send(JSON.stringify({ id: row.id, type: row.type, properties: JSON.parse(String(row.properties)) }))
    }
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== "string") return
    if (data === "ping") {
      socket.send("pong")
      return
    }
    let value: unknown
    try {
      value = JSON.parse(data)
    } catch {
      return
    }
    if (!isRecord(value) || value.type !== "fieldart.file.response" || typeof value.id !== "string") return
    let pending = this.pendingFiles.get(value.id)
    if (!pending) return
    this.pendingFiles.delete(value.id)
    clearTimeout(pending.timer)
    if (value.ok === true && isRecord(value.result)) {
      pending.resolve({ ok: true, result: value.result })
      return
    }
    pending.resolve({
      ok: false,
      error: typeof value.error === "string" ? value.error : "Artwork tool failed",
      source: typeof value.source === "string" ? value.source : undefined,
    })
  }

  private async prompt(request: Request, sessionID: string): Promise<Response> {
    let body = (await request.json().catch(() => undefined)) as PromptBody | undefined
    let text = typeof body?.text === "string" ? body.text.trim() : ""
    if (!text) return new Response("Invalid text", { status: 400 })
    if (this.runningGeneration !== null && this.runningGeneration === this.generation) {
      return Response.json({ error: { message: "A prompt is already running in this session" } }, { status: 409 })
    }
    let gen = ++this.generation
    this.runningGeneration = gen
    let controller = new AbortController()
    this.runAbort = controller
    let live = () => gen === this.generation
    // Zombie runs must not write: suppressed events and history keep an
    // aborted run from interleaving with its replacement.
    let emit = (type: string, properties: Record<string, unknown>) => {
      if (live()) this.emit(type, properties)
    }
    let persist = (message: Message) => {
      if (live()) this.persistMessage(message)
    }
    try {
      let messages = this.loadHistory()
      this.admitPrompt(messages, sessionID, text, body ?? {}, emit, persist)
      await runAgent(
        {
          callModel: async (history, onDelta) => {
            let result = await this.callModel(history, onDelta, live, controller.signal)
            if (result.usage) {
              emit("conversation.usage", {
                sessionID,
                promptTokens: result.usage.promptTokens,
                completionTokens: result.usage.completionTokens,
                cachedTokens: result.usage.cachedTokens,
                cost: estimateCost(this.env.AI_MODEL, result.usage),
              })
            }
            return result
          },
          executeTool: (toolRequest) => this.requestBrowser(toolRequest, live),
          emit,
          persist,
          isAborted: () => !live(),
        },
        sessionID,
        messages,
      )
      emit("conversation.completed", { sessionID, aborted: !live() || undefined })
      return Response.json({ sessionID, aborted: !live() || undefined })
    } catch (error) {
      if (!live()) return Response.json({ sessionID, aborted: true })
      let message = error instanceof Error ? error.message : "Artwork generation failed"
      emit("conversation.failed", { sessionID, error: message })
      return Response.json({ sessionID, error: { message } }, { status: 502 })
    } finally {
      if (this.runningGeneration === gen) this.runningGeneration = null
      if (this.runAbort === controller) this.runAbort = null
    }
  }

  /** Append anchor or re-anchor context, then the user message. Append-only, always. */
  private admitPrompt(
    messages: Message[],
    sessionID: string,
    text: string,
    body: PromptBody,
    emit: (type: string, properties: Record<string, unknown>) => void,
    persist: (message: Message) => void,
  ) {
    let source = typeof body.source === "string" ? body.source : undefined
    let parameters = isRecord(body.parameters) ? body.parameters : undefined
    let push = (message: Message) => {
      messages.push(message)
      persist(message)
    }
    if (messages.length === 0) {
      if (source) push({ role: "user", content: anchorText("This conversation edits the artwork below.", source, parameters) })
    } else if (body.sourceEdited === true && source) {
      push({ role: "user", content: anchorText("The user manually edited artwork.js. Discard your working copy.", source, parameters) })
      emit("conversation.source.updated", { sessionID })
    } else if (body.parametersEdited === true && parameters) {
      push({ role: "user", content: `The user changed parameter values. Current parameter values: ${JSON.stringify(parameters)}` })
    }
    let messageID = newID("msg")
    emit("conversation.user", { sessionID, messageID, text })
    push({ role: "user", content: text })
  }

  private abort(sessionID: string): Response {
    this.generation++
    // Actively cancel the in-flight model stream, which also aborts the
    // upstream inference, rather than only orphaning the run.
    this.runAbort?.abort()
    this.runAbort = null
    for (let [id, pending] of this.pendingFiles) {
      this.pendingFiles.delete(id)
      clearTimeout(pending.timer)
      pending.resolve({ ok: false, error: "The session was aborted" })
    }
    // The aborted run's own emits are generation-suppressed, so close the turn
    // here; clients derive their running state from the event log. A redundant
    // completed event on an idle session is harmless.
    this.emit("conversation.completed", { sessionID, aborted: true })
    return Response.json({ aborted: true, sessionID }, { status: 202 })
  }

  private async callModel(messages: Message[], onDelta: ModelDelta, live: () => boolean, signal: AbortSignal): Promise<ModelResult> {
    let lastError: unknown
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!live() || signal.aborted) return { text: "", reasoning: "", toolCalls: [] }
      try {
        let result = await executeModel(
          this.env,
          {
            messages: [{ role: "system", content: systemPrompt }, ...stripStaleScreenshots(messages)],
            tools: artworkTools,
            max_tokens: 16384,
            stream: true,
            stream_options: { include_usage: true },
          },
          signal,
        )
        if (result instanceof ReadableStream) return readModelStream(result, onDelta, signal)
        return parseModelResult(result)
      } catch (error) {
        // A cancelled request is not a failure; exit without retrying.
        if (signal.aborted || !live()) return { text: "", reasoning: "", toolCalls: [] }
        lastError = error
        // Retry transient inference failures; validation errors (4xx) recur identically.
        let message = error instanceof Error ? error.message : String(error)
        if (/\b400\b|validation/i.test(message)) break
        await new Promise((resolve) => setTimeout(resolve, (attempt + 1) * 1000))
      }
    }
    throw lastError instanceof Error ? lastError : new Error("The model request failed")
  }

  /** Ask a connected browser to run a tool. Resolves to an outcome, never throws. */
  /**
   * External-agent tool execution (the MCP path). Forwards the request to the
   * connected tab and returns the browser's verdict. External requests are
   * flagged so the tab marks its source dirty for any later internal prompt.
   */
  private async tool(request: Request): Promise<Response> {
    let body = (await request.json().catch(() => undefined)) as Record<string, unknown> | undefined
    if (!body || typeof body.type !== "string") return Response.json({ ok: false, error: "Invalid tool request" }, { status: 400 })
    let outcome = await this.requestBrowser(body as ToolRequest, () => true, true)
    return Response.json(outcome)
  }

  private async requestBrowser(request: ToolRequest, live: () => boolean, external = false): Promise<ToolOutcome> {
    // The browser reconnects after transient socket drops; give it a grace
    // period instead of failing the tool call instantly.
    let sockets = this.state.getWebSockets()
    for (let waited = 0; sockets.length === 0 && waited < 20_000; waited += 500) {
      if (!live()) return { ok: false, error: "The session was aborted" }
      await new Promise((resolve) => setTimeout(resolve, 500))
      sockets = this.state.getWebSockets()
    }
    if (sockets.length === 0) {
      return { ok: false, error: "No browser is connected to apply artwork changes" }
    }
    let id = newID("file")
    return new Promise<ToolOutcome>((resolve) => {
      let timer = setTimeout(() => {
        this.pendingFiles.delete(id)
        resolve({ ok: false, error: "The browser did not answer the artwork tool request" })
      }, fileRequestTimeoutMs)
      this.pendingFiles.set(id, { resolve, timer })
      let frame = JSON.stringify({ type: "fieldart.file.request", id, request, ...(external ? { external: true } : {}) })
      for (let socket of sockets) socket.send(frame)
    })
  }

  private emit(type: string, properties: Record<string, unknown>) {
    let id = newID("evt")
    this.state.storage.sql.exec("INSERT INTO event (id, type, properties) VALUES (?, ?, ?)", id, type, JSON.stringify(properties))
    let frame = JSON.stringify({ id, type, properties })
    for (let socket of this.state.getWebSockets()) {
      try {
        socket.send(frame)
      } catch {
        /* Closed sockets are cleaned up by the runtime. */
      }
    }
  }

  private loadHistory(): Message[] {
    let messages: Message[] = []
    for (let row of this.state.storage.sql.exec("SELECT message FROM history ORDER BY seq")) {
      let normalized = normalizeHistoryMessage(JSON.parse(String(row.message)) as Message)
      if (normalized) messages.push(normalized)
    }
    return repairDanglingToolCalls(messages)
  }

  private persistMessage(message: Message) {
    this.state.storage.sql.exec("INSERT INTO history (message) VALUES (?)", JSON.stringify(message))
  }
}

/** USD per million tokens: [input, output, cached input]. */
const modelPrices: Record<string, [number, number, number]> = {
  "@cf/moonshotai/kimi-k2.6": [0.95, 4.0, 0.16],
  "@cf/zai-org/glm-5.3-flash": [0.15, 0.5, 0.03],
  "@cf/openai/gpt-oss-120b": [0.35, 0.75, 0.35],
  "deepseek/deepseek-v4-flash-vision-exp": [0.22, 0.66, 0.022],
}

/** Estimated cost in USD for one model call; 0 when the model is unpriced. */
export function estimateCost(model: string, usage: { promptTokens: number; completionTokens: number; cachedTokens: number }): number {
  let prices = modelPrices[model]
  if (!prices) return 0
  let [input, output, cached] = prices
  let freshPrompt = Math.max(0, usage.promptTokens - usage.cachedTokens)
  return (freshPrompt * input + usage.cachedTokens * cached + usage.completionTokens * output) / 1_000_000
}

function anchorText(preamble: string, source: string, parameters: Record<string, unknown> | undefined): string {
  let parts = [preamble, `Current artwork.js:\n\`\`\`js\n${source}\n\`\`\``]
  if (parameters) parts.push(`Current parameter values: ${JSON.stringify(parameters)}`)
  return parts.join("\n\n")
}

/**
 * Screenshots are large in image tokens and are replayed with every model
 * call, so only the most recent one is sent; older ones become placeholders.
 * The stored history keeps every image for event replay and future UI use.
 */
function stripStaleScreenshots(messages: Message[]): Message[] {
  let lastImage = -1
  for (let [index, message] of messages.entries()) {
    if (isImageMessage(message)) lastImage = index
  }
  return messages.map((message, index) =>
    isImageMessage(message) && index !== lastImage
      ? { role: "user", content: "[An earlier screenshot was omitted. Take a new screenshot if you need to see the artwork.]" }
      : message,
  )
}

function isImageMessage(message: Message): boolean {
  return (
    message.role === "user" &&
    Array.isArray(message.content) &&
    message.content.some((part) => isRecord(part) && part.type === "image_url")
  )
}

/**
 * Sessions may contain history rows written by earlier request formats.
 * Keep chat-completions rows (including image content-part messages), flatten
 * Responses-format message items to plain chat messages, and drop anything
 * else (reasoning, function call items).
 */
/**
 * An aborted run can leave an assistant tool_calls message without its tool
 * responses, which the model endpoint rejects forever after. Close any
 * dangling calls with synthetic cancellation results. Deterministic, so
 * repaired history is byte-stable across calls and prompt caching holds.
 */
export function repairDanglingToolCalls(messages: Message[]): Message[] {
  let repaired: Message[] = []
  for (let index = 0; index < messages.length; index++) {
    let message = messages[index]
    repaired.push(message)
    if (message.role !== "assistant" || !Array.isArray(message.tool_calls)) continue
    let unresolved = new Map<string, string>()
    for (let call of message.tool_calls) {
      if (isRecord(call) && typeof call.id === "string") {
        let name = isRecord(call.function) && typeof call.function.name === "string" ? call.function.name : "tool"
        unresolved.set(call.id, name)
      }
    }
    while (index + 1 < messages.length && messages[index + 1].role === "tool") {
      index++
      let response = messages[index]
      if (typeof response.tool_call_id === "string") unresolved.delete(response.tool_call_id)
      repaired.push(response)
    }
    for (let [id, name] of unresolved) {
      repaired.push({ role: "tool", tool_call_id: id, name, content: "The user cancelled this tool call before it completed." })
    }
  }
  return repaired
}

function normalizeHistoryMessage(message: Message): Message | undefined {
  if (typeof message.role === "string" && Array.isArray(message.tool_calls)) {
    // Repair rows persisted with truncated (invalid JSON) tool arguments;
    // they poison every subsequent model call otherwise.
    return {
      ...message,
      tool_calls: message.tool_calls.map((call) =>
        isRecord(call) && isRecord(call.function)
          ? { ...call, function: { ...call.function, arguments: ensureJsonArguments(call.function.arguments) } }
          : call,
      ),
    }
  }
  if (typeof message.role === "string" && typeof message.content === "string") return message
  if (isImageMessage(message)) return message
  if (message.type === "message" && typeof message.role === "string" && Array.isArray(message.content)) {
    let text = message.content
      .flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : []))
      .join("\n")
    return { role: message.role, content: text }
  }
  return undefined
}

function newID(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
