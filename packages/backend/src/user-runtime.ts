import { Cause, Exit, Result } from "effect"
import { LLMError } from "@opencode-ai/llm"
import { ChatGPTCredentialManager } from "./auth/chatgpt-credential"
import { UserStorage } from "./database/user-storage"
import * as OpenCodeRuntime from "./opencode-runtime"
import type { ArtworkTools } from "./artwork-tools"

export type ConversationSocket = Pick<Bun.ServerWebSocket<unknown>, "send" | "close">

type ToolResult = {
  content?: string
  message?: string
  path?: string
  patch?: string
  additions?: number
  deletions?: number
  validationError?: string
}

type PendingTool = {
  sessionID: string
  socket: ConversationSocket
  resolve: (value: ToolResult) => void
  reject: (error: Error) => void
  timeout: ReturnType<typeof setTimeout>
}

export class UserRuntime {
  readonly credentials: ChatGPTCredentialManager
  private readonly storage: UserStorage
  private readonly opencode: OpenCodeRuntime.Runtime
  private readonly sockets = new Map<string, Set<ConversationSocket>>()
  private readonly pendingTools = new Map<string, PendingTool>()
  private readonly eventsReady: Promise<void>
  private activeRequests = 0

  constructor(filename: string, secret: string) {
    this.storage = new UserStorage(filename)
    this.credentials = new ChatGPTCredentialManager(this.storage, secret)
    this.opencode = OpenCodeRuntime.make(filename, this.credentials, (sessionID, request) =>
      this.executeArtworkTool(sessionID, request),
    )
    this.eventsReady = this.opencode.runPromise(
      OpenCodeRuntime.listenEvents((event) => {
        const sessionID = (event.data as { sessionID?: unknown }).sessionID
        if (typeof sessionID !== "string") return
        const message = this.sdkEvent(event)
        for (const socket of this.sockets.get(sessionID) ?? []) {
          try {
            socket.send(message)
          } catch {
            socket.close(1011, "Unable to send conversation")
          }
        }
      }),
    )
  }

  async storeCredential(value: string) {
    await this.storage.putCredential(value)
  }

  async openSocket(sessionID: string, socket: ConversationSocket) {
    await this.eventsReady
    const sockets = this.sockets.get(sessionID) ?? new Set()
    sockets.add(socket)
    this.sockets.set(sessionID, sockets)
    try {
      const latest = this.storage.latestEventSequence(sessionID)
      const events = latest === undefined
        ? []
        : await this.opencode.runPromise(OpenCodeRuntime.sessionEvents(sessionID, latest + 1))
      for (const event of events) {
        socket.send(this.sdkEvent(event))
      }
    } catch (error) {
      socket.close(1011, error instanceof Error ? error.message : "Unable to load events")
    }
  }

  message(socket: ConversationSocket, message: string | Buffer) {
    if (message === "ping") {
      socket.send("pong")
      return
    }
    if (typeof message !== "string") return
    try {
      const response = JSON.parse(message) as { type?: unknown; id?: unknown; ok?: unknown; result?: unknown; error?: unknown }
      if (response.type !== "fieldart.file.response" || typeof response.id !== "string") return
      const pending = this.pendingTools.get(response.id)
      if (!pending || pending.socket !== socket) return
      clearTimeout(pending.timeout)
      this.pendingTools.delete(response.id)
      if (response.ok === true && typeof response.result === "object" && response.result !== null) {
        pending.resolve(response.result as ToolResult)
      } else {
        pending.reject(new Error(typeof response.error === "string" ? response.error : "Artwork tool failed"))
      }
    } catch {}
  }

  closeSocket(sessionID: string, socket: ConversationSocket) {
    const sockets = this.sockets.get(sessionID)
    if (!sockets?.delete(socket)) return
    if (sockets.size === 0) this.sockets.delete(sessionID)
    for (const [id, pending] of this.pendingTools) {
      if (pending.sessionID !== sessionID || pending.socket !== socket) continue
      clearTimeout(pending.timeout)
      pending.reject(new Error("The artwork browser disconnected during the tool call"))
      this.pendingTools.delete(id)
    }
  }

  async fetch(request: Request) {
    this.activeRequests++
    try {
      return await this.handleRequest(request)
    } finally {
      this.activeRequests--
    }
  }

  isIdle() {
    return this.activeRequests === 0 && this.sockets.size === 0
  }

  private async handleRequest(request: Request) {
    await this.eventsReady
    const url = new URL(request.url)

    if (request.method === "POST" && url.pathname === "/api/opencode/session") {
      const session = await this.opencode.runPromise(OpenCodeRuntime.createSession)
      return Response.json({ sessionID: session.id }, { status: 201 })
    }
    if (request.method === "GET" && url.pathname === "/api/opencode/tools") {
      return Response.json({ tools: await this.opencode.runPromise(OpenCodeRuntime.toolNames) })
    }
    const abortMatch = url.pathname.match(/^\/api\/opencode\/session\/([^/]+)\/abort$/)
    if (request.method === "POST" && abortMatch) {
      await this.opencode.runPromise(OpenCodeRuntime.abortSession(abortMatch[1]))
      return Response.json({ aborted: true, sessionID: abortMatch[1] }, { status: 202 })
    }
    if (request.method === "POST" && url.pathname === "/api/opencode/prompt") {
      const input = await request.json() as { text?: unknown; sessionID?: unknown }
      if (typeof input.text !== "string" || input.text.length === 0) return new Response("Invalid text", { status: 400 })
      if (input.sessionID !== undefined && typeof input.sessionID !== "string") {
        return new Response("Invalid sessionID", { status: 400 })
      }
      const exit = await this.opencode.runPromiseExit(OpenCodeRuntime.runPrompt(input.text, input.sessionID))
      if (Exit.isSuccess(exit)) {
        return Response.json({
          sessionID: exit.value.session.id,
          eventTypes: exit.value.events.map((item) => item.event.type),
          messages: exit.value.messages,
        })
      }
      const failure = Cause.findError(exit.cause)
      const llmError = Result.isSuccess(failure) && failure.success instanceof LLMError ? failure.success : undefined
      const http = llmError && "http" in llmError.reason ? llmError.reason.http : undefined
      const error = llmError
        ? { message: llmError.message, kind: llmError.reason._tag, status: http?.response?.status,
            body: http?.body, requestId: http?.requestId }
        : { message: Cause.pretty(exit.cause) }
      console.error(error)
      return Response.json({ error }, { status: 502 })
    }
    return new Response("Not found", { status: 404 })
  }

  async dispose() {
    this.closeSockets()
    for (const pending of this.pendingTools.values()) {
      clearTimeout(pending.timeout)
      pending.reject(new Error("Server shutting down"))
    }
    this.sockets.clear()
    this.pendingTools.clear()
    await this.opencode.dispose()
    this.storage.close()
  }

  closeSockets() {
    for (const sockets of this.sockets.values()) {
      for (const socket of sockets) socket.close(1012, "Server restarting")
    }
  }

  private sdkEvent(event: { id: string; type: string; data: unknown }) {
    return JSON.stringify({ id: event.id, type: event.type, properties: event.data })
  }

  private executeArtworkTool(sessionID: string, request: ArtworkTools.Request) {
    const socket = this.sockets.get(sessionID)?.values().next().value
    if (!socket) return Promise.reject(new Error("The artwork browser is not connected. Open the artwork and try again."))
    const id = crypto.randomUUID()
    return new Promise<ToolResult>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingTools.delete(id)
        reject(new Error("The artwork browser did not answer the tool call"))
      }, 30_000)
      this.pendingTools.set(id, { sessionID, socket, resolve, reject, timeout })
      try {
        socket.send(JSON.stringify({ type: "fieldart.file.request", id, request }))
      } catch (error) {
        clearTimeout(timeout)
        this.pendingTools.delete(id)
        reject(error instanceof Error ? error : new Error("Unable to contact the artwork browser"))
      }
    })
  }
}
