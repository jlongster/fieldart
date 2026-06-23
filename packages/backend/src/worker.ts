import { DurableObject } from "cloudflare:workers"
import { Cause, Exit, Result } from "effect"
import { LLMError } from "@opencode-ai/llm"
import * as OpenCodeRuntime from "./opencode-runtime"
import { accountID, clientID, type Tokens, verifyIdentity } from "./auth/chatgpt"
import { ChatGPTCredentialManager } from "./auth/chatgpt-credential"
import { ChatGPTCloudflareCookies } from "./auth/chatgpt-cloudflare-cookies"
import { createSession, encrypt, userKey, verifySession } from "./auth/crypto"
import { inferenceConfig } from "./inference-config"
import { apiDocs } from "./api-docs"

interface Env {
  FIELDART_USER: DurableObjectNamespace<FieldArtUser>
  CHATGPT_AUTH: DurableObjectNamespace<ChatGPTAuthAttempt>
  FIELDART_SECRET: string
}

const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get("origin")
  if (!origin) return {}
  const allowed = origin === "null" || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")
  return allowed
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": "authorization, content-type, x-fieldart-user",
        "access-control-allow-methods": "GET, POST, OPTIONS",
      }
    : {}
}

const withCors = (request: Request, response: Response) => {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(corsHeaders(request))) headers.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export class FieldArtUser extends DurableObject<Env> {
  private readonly opencode: OpenCodeRuntime.Runtime
  private readonly eventsReady: Promise<void>
  private readonly chatgpt: ChatGPTCredentialManager
  private readonly chatgptCookies: ChatGPTCloudflareCookies
  private readonly pendingTools = new Map<string, { resolve: (value: { content?: string; message?: string; path?: string; patch?: string; additions?: number; deletions?: number; validationError?: string }) => void; reject: (error: Error) => void; timeout: ReturnType<typeof setTimeout> }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      const legacyContext = await ctx.storage.list({ prefix: "context:" })
      if (legacyContext.size > 0) await ctx.storage.delete([...legacyContext.keys()])
    })
    this.opencode = OpenCodeRuntime.make(ctx.storage, env.FIELDART_SECRET, (sessionID, request) => this.executeArtworkTool(sessionID, request))
    this.eventsReady = this.opencode.runPromise(
      OpenCodeRuntime.listenEvents((event) => {
        const sessionID = (event.data as { sessionID?: unknown }).sessionID
        if (typeof sessionID === "string") this.broadcastEvent(sessionID, event)
      }),
    )
    this.chatgpt = new ChatGPTCredentialManager(ctx.storage, env.FIELDART_SECRET)
    this.chatgptCookies = new ChatGPTCloudflareCookies(ctx.storage)
  }

  async storeChatGPTCredential(value: string) {
    await this.ctx.storage.put("chatgpt-credential", value)
  }

  private sdkEvent(event: { id: string; type: string; data: unknown }) {
    return JSON.stringify({ id: event.id, type: event.type, properties: event.data })
  }

  private broadcastEvent(sessionID: string, event: { id: string; type: string; data: unknown }) {
    const message = this.sdkEvent(event)
    for (const socket of this.ctx.getWebSockets(sessionID)) {
      try {
        socket.send(message)
      } catch {
        socket.close(1011, "Unable to send conversation")
      }
    }
  }

  private executeArtworkTool(sessionID: string, request: import("./artwork-tools").ArtworkTools.Request) {
    const socket = this.ctx.getWebSockets(sessionID)[0]
    if (!socket) return Promise.reject(new Error("The artwork browser is not connected. Open the artwork and try again."))
    const id = crypto.randomUUID()
    return new Promise<{ content?: string; message?: string; path?: string; patch?: string; additions?: number; deletions?: number; validationError?: string }>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingTools.delete(id)
        reject(new Error("The artwork browser did not answer the tool call"))
      }, 30_000)
      this.pendingTools.set(id, { resolve, reject, timeout })
      try {
        socket.send(JSON.stringify({ type: "fieldart.file.request", id, request }))
      } catch (error) {
        clearTimeout(timeout)
        this.pendingTools.delete(id)
        reject(error instanceof Error ? error : new Error("Unable to contact the artwork browser"))
      }
    })
  }

  webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
    if (message === "ping") socket.send("pong")
    if (typeof message !== "string") return
    try {
      const response = JSON.parse(message) as { type?: unknown; id?: unknown; ok?: unknown; result?: unknown; error?: unknown }
      if (response.type !== "fieldart.file.response" || typeof response.id !== "string") return
      const pending = this.pendingTools.get(response.id)
      if (!pending) return
      clearTimeout(pending.timeout)
      this.pendingTools.delete(response.id)
      if (response.ok === true && typeof response.result === "object" && response.result !== null) {
        console.log("[FieldArt tools] Browser operation succeeded", { id: response.id, result: response.result })
        pending.resolve(response.result as { content?: string; message?: string; path?: string; patch?: string; additions?: number; deletions?: number; validationError?: string })
        return
      }
      console.error("[FieldArt tools] Browser operation failed", { id: response.id, error: response.error })
      pending.reject(new Error(typeof response.error === "string" ? response.error : "Artwork tool failed"))
    } catch {
      return
    }
  }

  webSocketClose(socket: WebSocket, code: number, reason: string, wasClean: boolean) {
    socket.close(code, reason)
  }

  async fetch(request: Request) {
    await this.eventsReady
    const url = new URL(request.url)

    const eventsMatch = url.pathname.match(/^\/api\/opencode\/session\/([^/]+)\/events$/)
    if (request.method === "GET" && eventsMatch) {
      if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
        return new Response("Expected WebSocket upgrade", { status: 426 })
      }
      const sessionID = eventsMatch[1]
      const pair = new WebSocketPair()
      const [client, server] = Object.values(pair)
      this.ctx.acceptWebSocket(server, [sessionID])
      try {
        const latest = this.ctx.storage.sql.exec<{ seq: number }>(
          "SELECT seq FROM event_sequence WHERE aggregate_id = ?",
          sessionID,
        ).toArray()[0]
        const events = latest
          ? await this.opencode.runPromise(OpenCodeRuntime.sessionEvents(sessionID, latest.seq + 1))
          : []
        for (const event of events) server.send(this.sdkEvent(event))
      } catch (error) {
        server.close(1011, error instanceof Error ? error.message : "Unable to load events")
      }
      return new Response(null, { status: 101, webSocket: client })
    }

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

    if (request.method === "GET" && url.pathname === "/api/debug/chatgpt-curl") {
      try {
        const credential = await this.chatgpt.current()
        const sessionID = crypto.randomUUID()
        const body = JSON.stringify({
          model: "gpt-5.5",
          input: [{ role: "user", content: [{ type: "input_text", text: "Reply with exactly: CURL OK" }] }],
          instructions: "Reply with exactly: CURL OK",
          store: false,
          stream: true,
        })
        const headers = [
          `-H 'Authorization: Bearer ${credential.access}'`,
          ...(credential.accountID ? [`-H 'ChatGPT-Account-Id: ${credential.accountID}'`] : []),
          `-H 'originator: codex_cli_rs'`,
          `-H 'User-Agent: codex_cli_rs/0.138.0 (Mac OS 15; arm64)'`,
          `-H 'session-id: ${sessionID}'`,
          `-H 'Content-Type: application/json'`,
        ]
        return Response.json({
          command: [
            "curl --no-buffer --fail-with-body \\",
            "  -X POST \\",
            ...headers.map((header) => `  ${header} \\`),
            "  --data '" + body + "' \\",
            "  https://chatgpt.com/backend-api/codex/responses",
          ].join("\n"),
          expiresAt: credential.expires,
          warning: "This command contains a live OAuth bearer token. Do not share it or save it in shell history.",
        })
      } catch (error) {
        return Response.json(
          { error: error instanceof Error ? error.message : "No working ChatGPT credential" },
          { status: 404 },
        )
      }
    }

    if (request.method === "GET" && url.pathname === "/api/debug/chatgpt-endpoints") {
      const credential = await this.chatgpt.current()
      const headers = {
        authorization: `Bearer ${credential.access}`,
        ...(credential.accountID ? { "ChatGPT-Account-Id": credential.accountID } : {}),
        originator: "codex_cli_rs",
        "user-agent": "codex_cli_rs/0.138.0 (Mac OS 15; arm64)",
      }
      const responsesBody = JSON.stringify({
        model: "gpt-5.5",
        input: [{ role: "user", content: [{ type: "input_text", text: "Reply with exactly: OK" }] }],
        instructions: "Reply with exactly: OK",
        store: false,
        stream: true,
      })
      const probes = [
        { endpoint: "https://chatgpt.com/backend-api/codex/models?client_version=0.138.0", method: "GET" },
        { endpoint: "https://chatgpt.com/backend-api/wham/models?client_version=0.138.0", method: "GET" },
        { endpoint: "https://api.openai.com/v1/models", method: "GET" },
        { endpoint: "https://chatgpt.com/backend-api/codex/responses", method: "POST", body: responsesBody },
        { endpoint: "https://chatgpt.com/backend-api/wham/responses", method: "POST", body: responsesBody },
        { endpoint: "https://api.openai.com/v1/responses", method: "POST", body: responsesBody },
      ]
      const results = []
      for (const probe of probes) {
        const probeHeaders = { ...headers, ...(probe.body ? { "content-type": "application/json" } : {}) }
        const init = { method: probe.method, headers: probeHeaders, body: probe.body, redirect: "manual" as const }
        const endpoint = probe.endpoint
        const response = endpoint.startsWith("https://chatgpt.com/")
          ? await this.chatgptCookies.fetch(endpoint, init)
          : await fetch(endpoint, init)
        const body = await response.text()
        console.log(body)
        results.push({
          endpoint,
          status: response.status,
          contentType: response.headers.get("content-type"),
          location: response.headers.get("location"),
          requestId: response.headers.get("x-request-id") ?? response.headers.get("cf-ray"),
          body,
          setCookieNames: response.headers.getSetCookie().map((value) => value.split("=", 1)[0]),
        })
      }
      return Response.json(results)
    }

    if (request.method === "POST" && url.pathname === "/api/opencode/prompt") {
      const input = await request.json<{ text?: unknown; sessionID?: unknown }>()
      if (typeof input.text !== "string" || input.text.length === 0) return new Response("Invalid text", { status: 400 })
      if (input.sessionID !== undefined && typeof input.sessionID !== "string") {
        return new Response("Invalid sessionID", { status: 400 })
      }
      const exit = await this.opencode.runPromiseExit(OpenCodeRuntime.runPrompt(input.text, input.sessionID))
      if (Exit.isSuccess(exit)) {
        const result = exit.value
        return Response.json({
          sessionID: result.session.id,
          eventTypes: result.events.map((item) => item.event.type),
          messages: result.messages,
        })
      }
      const failure = Cause.findError(exit.cause)
      const llmError = Result.isSuccess(failure) && failure.success instanceof LLMError ? failure.success : undefined
      const http = llmError && "http" in llmError.reason ? llmError.reason.http : undefined
      const error = llmError
        ? {
            message: llmError.message,
            kind: llmError.reason._tag,
            status: http?.response?.status,
            body: http?.body,
            requestId: http?.requestId,
            accountHeaderPresent: Boolean(http?.request.headers["chatgpt-account-id"]),
          }
        : { message: Cause.pretty(exit.cause) }
      console.error(error)
      return Response.json({ error }, { status: 502 })
    }

    return new Response("Not found", { status: 404 })
  }
}

type AttemptRow = {
  status: "pending" | "complete" | "failed"
  device_auth_id: string
  user_code: string
  interval_ms: number
  next_poll: number
  expires: number
  session_token: string | null
  error: string | null
}

export class ChatGPTAuthAttempt extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS attempt (
      id INTEGER PRIMARY KEY CHECK (id = 1), status TEXT NOT NULL, device_auth_id TEXT NOT NULL,
      user_code TEXT NOT NULL, interval_ms INTEGER NOT NULL, next_poll INTEGER NOT NULL,
      expires INTEGER NOT NULL, session_token TEXT, error TEXT
    )`)
  }

  async start() {
    const existing = this.row()
    if (existing) return this.public(existing)
    const response = await fetch("https://auth.openai.com/api/accounts/deviceauth/usercode", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "opencode/fieldart" },
      body: JSON.stringify({ client_id: clientID }),
    })
    if (!response.ok) throw new Error(`OpenAI device authorization failed: ${response.status}`)
    const value = await response.json<{ device_auth_id: string; user_code: string; interval: string }>()
    const now = Date.now()
    const interval = Math.max(Number.parseInt(value.interval) || 5, 1) * 1000 + 3000
    this.ctx.storage.sql.exec(
      "INSERT INTO attempt VALUES (1, 'pending', ?, ?, ?, ?, ?, NULL, NULL)",
      value.device_auth_id, value.user_code, interval, now, now + 10 * 60 * 1000,
    )
    return this.public(this.row()!)
  }

  async poll() {
    const row = this.row()
    if (!row) throw new Error("OAuth attempt not found")
    if (row.status !== "pending") return this.public(row)
    if (row.expires <= Date.now()) return this.fail("OAuth attempt expired")
    if (row.next_poll > Date.now()) return this.public(row)
    this.ctx.storage.sql.exec("UPDATE attempt SET next_poll = ? WHERE id = 1", Date.now() + row.interval_ms)
    const response = await fetch("https://auth.openai.com/api/accounts/deviceauth/token", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "opencode/fieldart" },
      body: JSON.stringify({ device_auth_id: row.device_auth_id, user_code: row.user_code }),
    })
    if (response.status === 403 || response.status === 404) return this.public(this.row()!)
    if (!response.ok) return this.fail(`Device authorization failed: ${response.status}`)
    const code = await response.json<{ authorization_code: string; code_verifier: string }>()
    const tokenResponse = await fetch("https://auth.openai.com/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "opencode/fieldart" },
      body: new URLSearchParams({
        grant_type: "authorization_code", code: code.authorization_code,
        redirect_uri: "https://auth.openai.com/deviceauth/callback", client_id: clientID,
        code_verifier: code.code_verifier,
      }),
    })
    if (!tokenResponse.ok) return this.fail(`Token exchange failed: ${tokenResponse.status}`)
    try {
      const tokens = await tokenResponse.json<Tokens>()
      const identity = await verifyIdentity(tokens.id_token)
      const userID = await userKey(identity.issuer, identity.subject)
      const credential = await encrypt(this.env.FIELDART_SECRET, {
        type: "oauth", methodID: "chatgpt-headless", access: tokens.access_token,
        refresh: tokens.refresh_token, expires: Date.now() + (tokens.expires_in ?? 3600) * 1000,
        accountID: accountID(tokens.id_token, tokens.access_token),
      })
      await this.env.FIELDART_USER.getByName(userID).storeChatGPTCredential(credential)
      const session = await createSession(this.env.FIELDART_SECRET, userID)
      this.ctx.storage.sql.exec("UPDATE attempt SET status = 'complete', session_token = ?, error = NULL WHERE id = 1", session)
      return this.public(this.row()!)
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : "OAuth completion failed")
    }
  }

  private row() { return this.ctx.storage.sql.exec<AttemptRow>("SELECT * FROM attempt WHERE id = 1").toArray()[0] }
  private fail(error: string) {
    this.ctx.storage.sql.exec("UPDATE attempt SET status = 'failed', error = ? WHERE id = 1", error)
    return this.public(this.row()!)
  }
  private public(row: AttemptRow) {
    return { status: row.status, url: "https://auth.openai.com/codex/device", userCode: row.user_code,
      expiresAt: row.expires, pollAfterMs: Math.max(row.next_poll - Date.now(), 0),
      sessionToken: row.session_token, error: row.error }
  }
}

const cookie = (token: string) =>
  `fieldart_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`

const sessionToken = (request: Request) => {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1]
  if (bearer) return bearer
  return request.headers.get("cookie")?.match(/(?:^|;\s*)fieldart_session=([^;]+)/)?.[1]
}

export default {
  async fetch(request: Request, env: Env) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) })
    const url = new URL(request.url)
    if (url.pathname === "/health") return withCors(request, Response.json({ ok: true }))
    if (url.pathname === "/api/docs") {
      return withCors(
        request,
        new Response(apiDocs(), { headers: { "content-type": "text/markdown; charset=utf-8" } }),
      )
    }
    if (url.pathname === "/api/config") {
      return withCors(
        request,
        Response.json({
          inference: inferenceConfig.method,
          model: inferenceConfig.method === "zen" ? inferenceConfig.zen.model : inferenceConfig.chatgpt.model,
          requiresAuthentication: inferenceConfig.method === "chatgpt",
        }),
      )
    }

    if (request.method === "GET" && url.pathname === "/api/auth/session") {
      const token = sessionToken(request)
      const userID = token ? await verifySession(env.FIELDART_SECRET, token) : undefined
      return withCors(
        request,
        userID
          ? Response.json({ authenticated: true })
          : Response.json({ authenticated: false }, { status: 401 }),
      )
    }

    if (request.method === "POST" && url.pathname === "/api/auth/chatgpt/start") {
      const attemptID = crypto.randomUUID()
      const result = await env.CHATGPT_AUTH.getByName(attemptID).start()
      return withCors(request, Response.json({ attemptID, ...result }))
    }

    const authMatch = url.pathname.match(/^\/api\/auth\/chatgpt\/([^/]+)$/)
    if (request.method === "GET" && authMatch) {
      try {
        const result = await env.CHATGPT_AUTH.getByName(authMatch[1]).poll()
        const response = Response.json(result)
        if (result.status === "complete" && result.sessionToken) response.headers.set("set-cookie", cookie(result.sessionToken))
        return withCors(request, response)
      } catch (error) {
        return withCors(request, Response.json({ status: "failed", error: error instanceof Error ? error.message : "OAuth polling failed" }, { status: 500 }))
      }
    }

    const token = sessionToken(request)
    const verifiedUser = token ? await verifySession(env.FIELDART_SECRET, token) : undefined
    const isWebSocket = request.headers.get("upgrade")?.toLowerCase() === "websocket"
    const developmentUser = request.headers.get("x-fieldart-user") ?? (isWebSocket ? url.searchParams.get("user") : null)
    const userID = inferenceConfig.method === "chatgpt" ? verifiedUser : verifiedUser ?? developmentUser
    if (!userID) {
      return withCors(
        request,
        new Response(inferenceConfig.method === "chatgpt" ? "Authentication required" : "Missing x-fieldart-user header", {
          status: 401,
        }),
      )
    }

    const response = await env.FIELDART_USER.getByName(userID).fetch(request)
    return isWebSocket ? response : withCors(request, response)
  },
} satisfies ExportedHandler<Env>
