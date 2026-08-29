import type { Env } from "./env"
import { ArtworkSession } from "./session"

export { ArtworkSession }

const sessionRoute = /^\/api\/session\/([^/]+)\/(events|abort)$/

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    let url = new URL(request.url)
    if (url.pathname === "/health") return Response.json({ ok: true })
    if (url.pathname === "/api/session" && request.method === "POST") {
      return Response.json({ sessionID: newSessionID() }, { status: 201 })
    }
    if (url.pathname === "/api/prompt" && request.method === "POST") {
      let body = (await request.json().catch(() => undefined)) as { text?: unknown; sessionID?: unknown } | undefined
      if (typeof body?.text !== "string" || body.text.trim().length === 0) return new Response("Invalid text", { status: 400 })
      let sessionID = body.sessionID === undefined ? newSessionID() : body.sessionID
      if (typeof sessionID !== "string" || sessionID.length === 0) return new Response("Invalid sessionID", { status: 400 })
      return sessionStub(env, sessionID).fetch(sessionURL("prompt", sessionID), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: body.text }),
      })
    }
    let match = url.pathname.match(sessionRoute)
    if (match) {
      let sessionID = decodeURIComponent(match[1])
      return sessionStub(env, sessionID).fetch(new Request(sessionURL(match[2], sessionID), request))
    }
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 })
    return env.ASSETS.fetch(request)
  },
}

function sessionStub(env: Env, sessionID: string) {
  return env.SESSION.get(env.SESSION.idFromName(sessionID))
}

function sessionURL(path: string, sessionID: string) {
  return `https://session/${path}?session=${encodeURIComponent(sessionID)}`
}

function newSessionID() {
  return `ses_${crypto.randomUUID().replaceAll("-", "")}`
}
