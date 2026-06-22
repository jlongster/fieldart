import { exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"

describe("FieldArt Worker", () => {
  it("responds to health checks", async () => {
    const response = await exports.default.fetch("http://fieldart.test/health")
    expect(await response.json()).toEqual({ ok: true })
  })

  it("runs an OpenCode V2 prompt inside a user Durable Object", async () => {
    const response = await exports.default.fetch("http://fieldart.test/api/opencode/prompt", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-fieldart-user": crypto.randomUUID(),
      },
      body: JSON.stringify({ text: "Say hello" }),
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
  })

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
    })
    expect(JSON.parse(admitted)).toEqual(expect.objectContaining({
      id: expect.stringMatching(/^evt_/),
      type: "session.next.prompt.admitted",
      properties: expect.objectContaining({ sessionID, prompt: { text: "Say hello" } }),
    }))
    await prompt
    socket.close(1000, "test complete")
  }, 30_000)
})
