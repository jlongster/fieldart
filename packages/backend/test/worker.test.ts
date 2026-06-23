import { exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createTwoFilesPatch, diffLines } from "diff"

describe("FieldArt Worker", () => {
  it("responds to health checks", async () => {
    const response = await exports.default.fetch("http://fieldart.test/health")
    expect(await response.json()).toEqual({ ok: true })
  })

  it("advertises the browser-backed artwork tools", async () => {
    const response = await exports.default.fetch("http://fieldart.test/api/opencode/tools", {
      headers: { "x-fieldart-user": crypto.randomUUID() },
    })
    expect(await response.json()).toEqual({ tools: ["read", "edit", "write"] })
  })

  it("runs an OpenCode V2 prompt inside a user Durable Object", async () => {
    const user = crypto.randomUUID()
    const sessionResponse = await exports.default.fetch("http://fieldart.test/api/opencode/session", {
      method: "POST",
      headers: { "x-fieldart-user": user },
    })
    const { sessionID } = await sessionResponse.json<{ sessionID: string }>()
    const socketResponse = await exports.default.fetch(
      `http://fieldart.test/api/opencode/session/${sessionID}/events?user=${user}`,
      { headers: { upgrade: "websocket" } },
    )
    const socket = socketResponse.webSocket!
    socket.accept()
    socket.addEventListener("message", respondToArtworkTool(socket))
    const response = await exports.default.fetch("http://fieldart.test/api/opencode/prompt", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-fieldart-user": user,
      },
      body: JSON.stringify({ sessionID, text: "Say hello" }),
    })

    expect(response.status).toBe(200)
    const result = await response.json<{
      sessionID: string
      eventTypes: string[]
      messages: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>
    }>()
    expect(result.sessionID).toMatch(/^ses_/)
    expect(result.eventTypes).toContain("session.next.prompt.admitted")
    expect(result.eventTypes).toContain("session.next.step.ended")
    expect(result.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "user" }),
        expect.objectContaining({
          type: "assistant",
          content: expect.arrayContaining([
            expect.objectContaining({ type: "text", text: expect.any(String) }),
          ]),
        }),
      ]),
    )
    socket.close(1000, "test complete")
  }, 30_000)

  it("keeps backend system instructions out of conversation messages", async () => {
    const user = crypto.randomUUID()
    const sessionResponse = await exports.default.fetch("http://fieldart.test/api/opencode/session", {
      method: "POST",
      headers: { "x-fieldart-user": user },
    })
    const { sessionID } = await sessionResponse.json<{ sessionID: string }>()
    const response = await exports.default.fetch("http://fieldart.test/api/opencode/prompt", {
      method: "POST",
      headers: { "content-type": "application/json", "x-fieldart-user": user },
      body: JSON.stringify({
        sessionID,
        text: "Say hello",
      }),
    })

    expect(response.status).toBe(200)
    const result = await response.json<{
      messages: Array<{ type: string; text?: string }>
    }>()
    expect(result.messages.filter((message) => message.type === "system")).toEqual([])
    expect(result.messages.find((message) => message.type === "user")?.text).toBe("Say hello")

    const followUp = await exports.default.fetch("http://fieldart.test/api/opencode/prompt", {
      method: "POST",
      headers: { "content-type": "application/json", "x-fieldart-user": user },
      body: JSON.stringify({
        sessionID,
        text: "Say hello again",
      }),
    })
    const followUpResult = await followUp.json<{ messages: Array<{ type: string }> }>()
    expect(followUpResult.messages.filter((message) => message.type === "system")).toEqual([])
  }, 30_000)

  it("streams native OpenCode events from a hibernatable WebSocket", async () => {
    const user = crypto.randomUUID()
    const sessionResponse = await exports.default.fetch("http://fieldart.test/api/opencode/session", {
      method: "POST",
      headers: { "x-fieldart-user": user },
    })
    const { sessionID } = await sessionResponse.json<{ sessionID: string }>()
    const response = await exports.default.fetch(
      `http://fieldart.test/api/opencode/session/${sessionID}/events?user=${user}`,
      { headers: { upgrade: "websocket" } },
    )

    expect(response.status).toBe(101)
    const socket = response.webSocket!
    socket.accept()
    const prompt = exports.default.fetch("http://fieldart.test/api/opencode/prompt", {
      method: "POST",
      headers: { "content-type": "application/json", "x-fieldart-user": user },
      body: JSON.stringify({ sessionID, text: "Say hello" }),
    })
    const admitted = await new Promise<string>((resolve) => {
      socket.addEventListener("message", (event) => {
        const message = JSON.parse(event.data as string)
        if (message.type === "session.next.prompt.admitted") resolve(event.data as string)
      })
      socket.addEventListener("message", respondToArtworkTool(socket))
    })
    expect(JSON.parse(admitted)).toEqual(expect.objectContaining({
      id: expect.stringMatching(/^evt_/),
      type: "session.next.prompt.admitted",
      properties: expect.objectContaining({ sessionID, prompt: { text: "Say hello" } }),
    }))
    await prompt
    socket.close(1000, "test complete")
  }, 60_000)
})

function respondToArtworkTool(socket: WebSocket) {
  return (event: MessageEvent) => {
    const message = JSON.parse(event.data as string)
    if (message.type !== "fieldart.file.request") return
    const source = "import { defineArtwork, scene } from '@fieldnote/art'\nexport default defineArtwork({ id: 'test', parameters: {}, create() { return scene() } })"
    const result = message.request.type === "read"
      ? { content: source }
      : message.request.type === "edit"
        ? (() => {
            const after = source.replace(message.request.oldString, message.request.newString)
            const changes = diffLines(source, after)
            return {
              message: "edit succeeded",
              path: "artwork.ts",
              patch: createTwoFilesPatch("artwork.ts", "artwork.ts", source, after),
              additions: changes.filter((change) => change.added).reduce((sum, change) => sum + (change.count ?? 0), 0),
              deletions: changes.filter((change) => change.removed).reduce((sum, change) => sum + (change.count ?? 0), 0),
            }
          })()
        : { message: `${message.request.type} succeeded` }
    socket.send(JSON.stringify({ type: "fieldart.file.response", id: message.id, ok: true, result }))
  }
}
