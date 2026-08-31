import { describe, expect, test } from "bun:test"

import { parseModelResult, readModelStream } from "../src/model"

function sseStream(events: string[]): ReadableStream<Uint8Array> {
  let encoder = new TextEncoder()
  return new ReadableStream({
    start(controller) {
      for (let event of events) controller.enqueue(encoder.encode(`data: ${event}\n\n`))
      controller.close()
    },
  })
}

describe("parseModelResult", () => {
  test("parses OpenAI chat.completion results", () => {
    let result = parseModelResult({
      choices: [{ message: { content: "hi", tool_calls: [{ id: "c1", function: { name: "edit", arguments: "{}" } }] } }],
    })
    expect(result.text).toBe("hi")
    expect(result.toolCalls).toEqual([{ id: "c1", name: "edit", arguments: "{}" }])
  })

  test("parses simplified Workers AI results", () => {
    let result = parseModelResult({ response: "hello", tool_calls: [{ name: "write", arguments: { content: "x" } }] })
    expect(result.text).toBe("hello")
    expect(result.toolCalls[0]).toMatchObject({ name: "write" })
  })
})

describe("readModelStream", () => {
  test("assembles OpenAI chat chunks and reports deltas", async () => {
    let deltas: string[] = []
    let result = await readModelStream(
      sseStream([
        JSON.stringify({ choices: [{ delta: { content: "Hel" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "lo" } }] }),
        "[DONE]",
      ]),
      (delta) => deltas.push(delta),
    )
    expect(result.text).toBe("Hello")
    expect(deltas).toEqual(["Hel", "lo"])
    expect(result.toolCalls).toEqual([])
  })

  test("assembles streamed tool call fragments by index", async () => {
    let result = await readModelStream(
      sseStream([
        JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "edit", arguments: "{\"old" } }] } }] }),
        JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "String\": \"a\"}" } }] } }] }),
        "[DONE]",
      ]),
      () => {},
    )
    expect(result.toolCalls).toEqual([{ id: "c1", name: "edit", arguments: '{"oldString": "a"}' }])
  })

  test("abort cancels the stream mid-read and returns the partial result", async () => {
    let encoder = new TextEncoder()
    let cancelled = false
    let release: (() => void) | undefined
    let stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (!release) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'))
          // Block the next chunk forever; only an abort can end the read.
          await new Promise<void>((resolve) => { release = resolve })
          controller.close()
        }
      },
      cancel() {
        cancelled = true
        release?.()
      },
    })
    let controller = new AbortController()
    let deltas: string[] = []
    let pending = readModelStream(stream, (delta) => {
      deltas.push(delta)
      // Abort as soon as the first delta lands, while read() is blocked.
      controller.abort()
    }, controller.signal)
    let result = await pending
    expect(deltas).toEqual(["partial"])
    expect(result.text).toBe("partial")
    expect(result.toolCalls).toEqual([])
    expect(cancelled).toBe(true)
  })

  test("streams reasoning deltas on their own channel", async () => {
    let channels: Array<[string, string]> = []
    let result = await readModelStream(
      sseStream([
        JSON.stringify({ choices: [{ delta: { reasoning_content: "think" } }] }),
        JSON.stringify({ choices: [{ delta: { reasoning_content: "ing" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "answer" } }] }),
        "[DONE]",
      ]),
      (delta, channel) => channels.push([channel, delta]),
    )
    expect(result.reasoning).toBe("thinking")
    expect(result.text).toBe("answer")
    expect(channels).toEqual([["reasoning", "think"], ["reasoning", "ing"], ["text", "answer"]])
  })

  test("assembles legacy per-chunk response text", async () => {
    let deltas: string[] = []
    let result = await readModelStream(sseStream([JSON.stringify({ response: "a" }), JSON.stringify({ response: "b" })]), (d) => deltas.push(d))
    expect(result.text).toBe("ab")
    expect(deltas).toEqual(["a", "b"])
  })
})
