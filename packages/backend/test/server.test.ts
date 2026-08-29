import { afterEach, describe, expect, it } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { startServer } from "../src/server"

const running: Array<ReturnType<typeof startServer>> = []
const directories: string[] = []

afterEach(async () => {
  for (const instance of running.splice(0)) {
    instance.server.stop(true)
    await instance.app.dispose()
  }
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const start = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "fieldart-"))
  directories.push(directory)
  const instance = startServer({
    hostname: "127.0.0.1",
    port: 0,
    dataDirectory: directory,
    frontendDirectory: directory,
    secret: "test-secret-at-least-32-bytes-long",
  })
  running.push(instance)
  return instance
}

describe("FieldArt server", () => {
  it("responds to health checks", async () => {
    const { server } = await start()
    const response = await fetch(new URL("/health", server.url))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })

  it("creates persistent OpenCode sessions for a user", async () => {
    const { server } = await start()
    const response = await fetch(new URL("/api/opencode/session", server.url), {
      method: "POST",
      headers: { "x-fieldart-user": "test-user" },
    })
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ sessionID: expect.stringMatching(/^ses_/) })
  })

  it("routes a conversation WebSocket and responds to heartbeats", async () => {
    const { server } = await start()
    const sessionResponse = await fetch(new URL("/api/opencode/session", server.url), {
      method: "POST",
      headers: { "x-fieldart-user": "socket-user" },
    })
    const { sessionID } = await sessionResponse.json<{ sessionID: string }>()
    const url = new URL(`/api/opencode/session/${sessionID}/events?user=socket-user`, server.url)
    url.protocol = "ws:"
    const socket = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true })
      socket.addEventListener("error", () => reject(new Error("WebSocket failed to open")), { once: true })
    })
    const pong = new Promise<string>((resolve) => {
      socket.addEventListener("message", (event) => {
        if (event.data === "pong") resolve(event.data)
      })
    })
    socket.send("ping")
    expect(await pong).toBe("pong")
    socket.close()
  })

  it("replays persisted conversation events after a restart", async () => {
    const first = await start()
    const sessionResponse = await fetch(new URL("/api/opencode/session", first.server.url), {
      method: "POST",
      headers: { "x-fieldart-user": "restart-user" },
    })
    const { sessionID } = await sessionResponse.json<{ sessionID: string }>()
    const dataDirectory = directories[0]
    first.server.stop(true)
    await first.app.dispose()
    running.splice(running.indexOf(first), 1)

    const second = startServer({
      hostname: "127.0.0.1",
      port: 0,
      dataDirectory,
      frontendDirectory: dataDirectory,
      secret: "test-secret-at-least-32-bytes-long",
    })
    running.push(second)
    const url = new URL(`/api/opencode/session/${sessionID}/events?user=restart-user`, second.server.url)
    url.protocol = "ws:"
    const socket = new WebSocket(url)
    const replayed = await new Promise<Record<string, unknown>>((resolve, reject) => {
      socket.addEventListener("message", (event) => resolve(JSON.parse(String(event.data))), { once: true })
      socket.addEventListener("error", () => reject(new Error("WebSocket failed to replay")), { once: true })
    })
    expect(replayed).toMatchObject({ type: "session.created", properties: { sessionID } })
    socket.close()
  })
})
