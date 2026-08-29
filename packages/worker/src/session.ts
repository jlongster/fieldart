import type { Env } from "./env"
import { systemPrompt } from "./system-prompt"
import { artworkTools, parseToolCall, toolResultText, type FileRequest, type FileResult } from "./tools"

const maxSteps = 24
const fileRequestTimeoutMs = 30_000

interface ToolCall {
  id: string
  name: string
  arguments: unknown
}

interface ModelResult {
  text: string
  toolCalls: ToolCall[]
}

interface PendingFile {
  resolve: (result: FileResult) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/**
 * One Durable Object per artwork conversation. It owns the durable event log,
 * the model message history, the event WebSockets, and the reverse file RPC to
 * the browser that applies read/edit/write operations to artwork.ts.
 */
export class ArtworkSession {
  private readonly state: DurableObjectState
  private readonly env: Env
  private readonly pendingFiles = new Map<string, PendingFile>()
  private running = false
  private aborted = false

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
    if (value.ok === true && isRecord(value.result)) pending.resolve(value.result as FileResult)
    else pending.reject(new Error(typeof value.error === "string" ? value.error : "Artwork tool failed"))
  }

  private async prompt(request: Request, sessionID: string): Promise<Response> {
    let body = (await request.json().catch(() => undefined)) as { text?: unknown } | undefined
    let text = typeof body?.text === "string" ? body.text.trim() : ""
    if (!text) return new Response("Invalid text", { status: 400 })
    if (this.running) return Response.json({ error: { message: "A prompt is already running in this session" } }, { status: 409 })
    this.running = true
    this.aborted = false
    try {
      await this.runAgent(sessionID, text)
      return Response.json({ sessionID, aborted: this.aborted || undefined })
    } catch (error) {
      let message = error instanceof Error ? error.message : "Artwork generation failed"
      return Response.json({ sessionID, error: { message } }, { status: 502 })
    } finally {
      this.running = false
    }
  }

  private abort(sessionID: string): Response {
    this.aborted = true
    for (let [id, pending] of this.pendingFiles) {
      this.pendingFiles.delete(id)
      clearTimeout(pending.timer)
      pending.reject(new Error("The session was aborted"))
    }
    return Response.json({ aborted: true, sessionID }, { status: 202 })
  }

  private async runAgent(sessionID: string, text: string) {
    let messages = this.loadHistory()
    let messageID = newID("msg")
    this.emit("conversation.user", { sessionID, messageID, text })
    this.pushHistory(messages, { role: "user", content: text })
    let assistantMessageID = newID("msg")
    this.emit("conversation.assistant", { sessionID, assistantMessageID })
    for (let step = 0; step < maxSteps; step++) {
      if (this.aborted) return
      let result = await this.runModel(messages)
      if (this.aborted) return
      let calls = result.toolCalls
      if (calls.length === 0) {
        this.emit("conversation.text", { sessionID, assistantMessageID, textID: newID("txt"), text: result.text })
        this.pushHistory(messages, { role: "assistant", content: result.text })
        return
      }
      this.pushHistory(messages, {
        role: "assistant",
        content: result.text,
        tool_calls: calls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name, arguments: typeof call.arguments === "string" ? call.arguments : JSON.stringify(call.arguments ?? {}) },
        })),
      })
      for (let call of calls) {
        if (this.aborted) return
        await this.runTool(sessionID, assistantMessageID, messages, call)
      }
    }
    throw new Error(`The model did not finish within ${maxSteps} steps`)
  }

  private async runTool(sessionID: string, assistantMessageID: string, messages: Record<string, unknown>[], call: ToolCall) {
    let callID = call.id
    let toolMessage = (content: string) => ({ role: "tool", tool_call_id: call.id, name: call.name, content })
    let request: FileRequest
    try {
      request = parseToolCall(call.name, call.arguments)
    } catch (error) {
      let message = error instanceof Error ? error.message : "Invalid tool call"
      this.emit("conversation.tool.failed", { sessionID, assistantMessageID, callID, tool: call.name, error: message })
      this.pushHistory(messages, toolMessage(`Error: ${message}`))
      return
    }
    this.emit("conversation.tool.called", { sessionID, assistantMessageID, callID, tool: request.type, input: request })
    try {
      let result = await this.requestFile(request)
      let content = toolResultText(request, result)
      this.emit("conversation.tool.success", { sessionID, assistantMessageID, callID, content, structured: result })
      this.pushHistory(messages, toolMessage(content))
    } catch (error) {
      let message = error instanceof Error ? error.message : "Artwork tool failed"
      this.emit("conversation.tool.failed", { sessionID, assistantMessageID, callID, tool: request.type, error: message })
      this.pushHistory(messages, toolMessage(`Error: ${message}`))
    }
  }

  private async runModel(messages: Record<string, unknown>[]): Promise<ModelResult> {
    let options = this.env.AI_GATEWAY ? { gateway: { id: this.env.AI_GATEWAY } } : undefined
    let result = await this.env.AI.run(
      this.env.AI_MODEL,
      {
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        tools: artworkTools,
        max_tokens: 4096,
      },
      options,
    )
    if (!isRecord(result)) throw new Error("The model returned an invalid response")
    // OpenAI chat.completion shape (gpt-oss models).
    if (Array.isArray(result.choices) && isRecord(result.choices[0]) && isRecord(result.choices[0].message)) {
      let message = result.choices[0].message
      return {
        text: typeof message.content === "string" ? message.content : "",
        toolCalls: normalizeToolCalls(message.tool_calls),
      }
    }
    // Simplified Workers AI shape (llama and similar models).
    return {
      text: typeof result.response === "string" ? result.response : "",
      toolCalls: normalizeToolCalls(result.tool_calls),
    }
  }

  /** Ask a connected browser to apply a file operation to artwork.ts. */
  private requestFile(request: FileRequest): Promise<FileResult> {
    let sockets = this.state.getWebSockets()
    if (sockets.length === 0) throw new Error("No browser is connected to apply artwork changes")
    let id = newID("file")
    return new Promise<FileResult>((resolve, reject) => {
      let timer = setTimeout(() => {
        this.pendingFiles.delete(id)
        reject(new Error("The browser did not answer the artwork file request"))
      }, fileRequestTimeoutMs)
      this.pendingFiles.set(id, { resolve, reject, timer })
      let frame = JSON.stringify({ type: "fieldart.file.request", id, request })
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

  private loadHistory(): Record<string, unknown>[] {
    let messages: Record<string, unknown>[] = []
    for (let row of this.state.storage.sql.exec("SELECT message FROM history ORDER BY seq")) {
      let normalized = normalizeHistoryMessage(JSON.parse(String(row.message)) as Record<string, unknown>)
      if (normalized) messages.push(normalized)
    }
    return messages
  }

  private pushHistory(messages: Record<string, unknown>[], message: Record<string, unknown>) {
    messages.push(message)
    this.state.storage.sql.exec("INSERT INTO history (message) VALUES (?)", JSON.stringify(message))
  }
}

/**
 * Sessions may contain history rows written by earlier request formats.
 * Keep chat-completions rows, flatten Responses-format message items to plain
 * chat messages, and drop anything else (reasoning, function call items).
 */
function normalizeHistoryMessage(message: Record<string, unknown>): Record<string, unknown> | undefined {
  if (typeof message.role === "string" && (typeof message.content === "string" || Array.isArray(message.tool_calls))) return message
  if (message.type === "message" && typeof message.role === "string" && Array.isArray(message.content)) {
    let text = message.content
      .flatMap((part) => (isRecord(part) && typeof part.text === "string" ? [part.text] : []))
      .join("\n")
    return { role: message.role, content: text }
  }
  return undefined
}

/** Accept tool calls in either the OpenAI shape or the legacy Workers AI shape. */
function normalizeToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return []
  let calls: ToolCall[] = []
  for (let item of value) {
    if (!isRecord(item)) continue
    let fn = isRecord(item.function) ? item.function : item
    if (typeof fn.name !== "string") continue
    calls.push({
      id: typeof item.id === "string" && item.id.length > 0 ? item.id : newID("call"),
      name: fn.name,
      arguments: fn.arguments,
    })
  }
  return calls
}

function newID(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
