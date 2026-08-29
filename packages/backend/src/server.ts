import { existsSync } from "node:fs"
import path from "node:path"
import { apiDocs } from "./api-docs"
import { ChatGPTAuthAttempts } from "./auth/chatgpt-attempt"
import { verifySession } from "./auth/crypto"
import { inferenceConfig } from "./inference-config"
import { UserRegistry } from "./user-registry"
import type { UserRuntime } from "./user-runtime"

export type SocketData = { user: UserRuntime; sessionID: string }

export type ServerOptions = {
  hostname?: string
  port?: number
  dataDirectory?: string
  frontendDirectory?: string
  secret?: string
}

const corsHeaders = (request: Request): Record<string, string> => {
  const origin = request.headers.get("origin")
  if (!origin) return {}
  const allowed = origin === "null" || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")
  return allowed ? {
    "access-control-allow-origin": origin,
    "access-control-allow-headers": "authorization, content-type, x-fieldart-user",
    "access-control-allow-methods": "GET, POST, OPTIONS",
  } : {}
}

const withCors = (request: Request, response: Response) => {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(corsHeaders(request))) headers.set(name, value)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

const sessionToken = (request: Request) => {
  const bearer = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1]
  return bearer ?? request.headers.get("cookie")?.match(/(?:^|;\s*)fieldart_session=([^;]+)/)?.[1]
}

const sessionCookie = (token: string, secure: boolean) =>
  `fieldart_session=${token}; Path=/; HttpOnly;${secure ? " Secure;" : ""} SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`

export class FieldArtApplication {
  readonly users: UserRegistry
  private readonly attempts: ChatGPTAuthAttempts

  constructor(
    private readonly secret: string,
    dataDirectory: string,
    private readonly frontendDirectory: string,
  ) {
    this.users = new UserRegistry(dataDirectory, secret)
    this.attempts = new ChatGPTAuthAttempts(this.users, secret)
  }

  async fetch(request: Request, server?: Bun.Server<SocketData>): Promise<Response | undefined> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) })
    const url = new URL(request.url)
    if (url.pathname === "/health") return withCors(request, Response.json({ ok: true }))
    if (url.pathname === "/api/docs") {
      return withCors(request, new Response(apiDocs(), { headers: { "content-type": "text/markdown; charset=utf-8" } }))
    }
    if (url.pathname === "/api/config") {
      return withCors(request, Response.json({
        inference: inferenceConfig.method,
        model: inferenceConfig.method === "zen" ? inferenceConfig.zen.model : inferenceConfig.chatgpt.model,
        requiresAuthentication: inferenceConfig.method === "chatgpt",
      }))
    }
    if (request.method === "GET" && url.pathname === "/api/auth/session") {
      const token = sessionToken(request)
      const userID = token ? await verifySession(this.secret, token) : undefined
      return withCors(request, userID
        ? Response.json({ authenticated: true })
        : Response.json({ authenticated: false }, { status: 401 }))
    }
    if (request.method === "POST" && url.pathname === "/api/auth/chatgpt/start") {
      return withCors(request, Response.json(await this.attempts.create()))
    }
    const authMatch = url.pathname.match(/^\/api\/auth\/chatgpt\/([^/]+)$/)
    if (request.method === "GET" && authMatch) {
      try {
        const result = await this.attempts.poll(authMatch[1])
        const response = Response.json(result)
        if (result.status === "complete" && result.sessionToken) {
          const secure = url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https"
          response.headers.set("set-cookie", sessionCookie(result.sessionToken, secure))
        }
        return withCors(request, response)
      } catch (error) {
        return withCors(request, Response.json({
          status: "failed",
          error: error instanceof Error ? error.message : "OAuth polling failed",
        }, { status: 404 }))
      }
    }

    if (url.pathname.startsWith("/api/")) {
      const token = sessionToken(request)
      const verifiedUser = token ? await verifySession(this.secret, token) : undefined
      const isWebSocket = request.headers.get("upgrade")?.toLowerCase() === "websocket"
      const developmentUser = request.headers.get("x-fieldart-user") ?? (isWebSocket ? url.searchParams.get("user") : null)
      const userID = inferenceConfig.method === "chatgpt" ? verifiedUser : verifiedUser ?? developmentUser
      if (!userID) {
        return withCors(request, new Response(
          inferenceConfig.method === "chatgpt" ? "Authentication required" : "Missing x-fieldart-user header",
          { status: 401 },
        ))
      }
      const user = await this.users.get(userID)
      const eventsMatch = url.pathname.match(/^\/api\/opencode\/session\/([^/]+)\/events$/)
      if (request.method === "GET" && eventsMatch) {
        if (!isWebSocket) return new Response("Expected WebSocket upgrade", { status: 426 })
        if (!server) return new Response("WebSocket server unavailable", { status: 503 })
        return server.upgrade(request, { data: { user, sessionID: eventsMatch[1] } })
          ? undefined
          : new Response("WebSocket upgrade failed", { status: 400 })
      }
      return withCors(request, await user.fetch(request))
    }
    return this.staticResponse(request, url)
  }

  dispose() {
    return this.users.dispose()
  }

  closeSockets() {
    return this.users.closeSockets()
  }

  private async staticResponse(request: Request, url: URL) {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 })
    let pathname: string
    try {
      pathname = decodeURIComponent(url.pathname)
    } catch {
      return new Response("Bad request", { status: 400 })
    }
    const root = path.resolve(this.frontendDirectory)
    const requested = path.resolve(root, `.${pathname}`)
    if (requested !== root && !requested.startsWith(`${root}${path.sep}`)) return new Response("Not found", { status: 404 })
    if (pathname.startsWith("/assets/") && !existsSync(requested)) return new Response("Not found", { status: 404 })
    const asset = pathname !== "/" && existsSync(requested) ? requested : path.join(root, "index.html")
    if (!existsSync(asset)) return new Response("Not found", { status: 404 })
    const headers = new Headers()
    headers.set("cache-control", pathname.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache")
    return new Response(request.method === "HEAD" ? null : Bun.file(asset), { headers })
  }
}

export const startServer = (options: ServerOptions = {}) => {
  const secret = options.secret ?? process.env.FIELDART_SECRET
  if (!secret || secret.length < 32) throw new Error("FIELDART_SECRET must contain at least 32 characters")
  const app = new FieldArtApplication(
    secret,
    options.dataDirectory ?? process.env.FIELDART_DATA_DIR ?? path.resolve("data"),
    options.frontendDirectory ?? process.env.FIELDART_FRONTEND_DIR ?? path.resolve(import.meta.dir, "../../frontend/dist"),
  )
  const server = Bun.serve<SocketData>({
    hostname: options.hostname ?? process.env.HOST ?? "0.0.0.0",
    port: options.port ?? Number.parseInt(process.env.PORT ?? "8787", 10),
    fetch: (request, bunServer) => app.fetch(request, bunServer),
    websocket: {
      open(socket) {
        void socket.data.user.openSocket(socket.data.sessionID, socket)
      },
      message(socket, message) {
        socket.data.user.message(socket, message)
      },
      close(socket) {
        socket.data.user.closeSocket(socket.data.sessionID, socket)
      },
    },
  })
  return { app, server }
}

if (import.meta.main) {
  const { app, server } = startServer()
  console.log(`FieldArt listening on ${server.url}`)
  let stopping = false
  const stop = async () => {
    if (stopping) return
    stopping = true
    const stopped = server.stop(false)
    await app.closeSockets()
    await stopped
    await app.dispose()
  }
  process.on("SIGINT", stop)
  process.on("SIGTERM", stop)
}
