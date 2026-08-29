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

  test("assembles legacy per-chunk response text", async () => {
    let deltas: string[] = []
    let result = await readModelStream(sseStream([JSON.stringify({ response: "a" }), JSON.stringify({ response: "b" })]), (d) => deltas.push(d))
    expect(result.text).toBe("ab")
    expect(deltas).toEqual(["a", "b"])
  })
})
