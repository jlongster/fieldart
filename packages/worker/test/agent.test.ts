import { describe, expect, test } from "bun:test"

import { ensureJsonArguments, runAgent, type AgentDeps, type Message } from "../src/agent"
import type { ModelResult } from "../src/model"
import type { ToolOutcome, ToolRequest } from "../src/tools"

function makeDeps(turns: ModelResult[], outcomes: ToolOutcome[]) {
  let events: Array<{ type: string; properties: Record<string, unknown> }> = []
  let persisted: Message[] = []
  let requests: ToolRequest[] = []
  let deps: AgentDeps = {
    callModel: async () => {
      let turn = turns.shift()
      if (!turn) throw new Error("No scripted model turn left")
      return turn
    },
    executeTool: async (request) => {
      requests.push(request)
      return outcomes.shift() ?? { ok: false, error: "No scripted outcome left" }
    },
    emit: (type, properties) => events.push({ type, properties }),
    persist: (message) => persisted.push(message),
    isAborted: () => false,
  }
  return { deps, events, persisted, requests }
}

describe("runAgent", () => {
  test("runs tool calls, feeds outcomes back, and finishes with text", async () => {
    let { deps, events, persisted, requests } = makeDeps(
      [
        { text: "", reasoning: "", toolCalls: [{ id: "call_1", name: "edit", arguments: { oldString: "red", newString: "blue" } }] },
        { text: "Done: the color is now blue.", reasoning: "", toolCalls: [] },
      ],
      [{ ok: true, result: { message: "Edited artwork.ts successfully", patch: "p", additions: 1, deletions: 1 } }],
    )
    let messages: Message[] = [{ role: "user", content: "make it blue" }]
    await runAgent(deps, "ses_1", messages)

    expect(requests).toEqual([{ type: "edit", path: "artwork.ts", oldString: "red", newString: "blue" }])
    expect(events.map((event) => event.type)).toEqual([
      "conversation.assistant",
      "conversation.tool.called",
      "conversation.tool.success",
      "conversation.text",
    ])
    expect(persisted.at(-2)).toMatchObject({ role: "tool", tool_call_id: "call_1", content: "Edited artwork.ts successfully" })
    expect(persisted.at(-1)).toEqual({ role: "assistant", content: "Done: the color is now blue." })
    expect(messages).toHaveLength(1 + persisted.length)
  })

  test("failed tools report the error with the current source and let the model recover", async () => {
    let { deps, events, persisted } = makeDeps(
      [
        { text: "", reasoning: "", toolCalls: [{ id: "call_1", name: "edit", arguments: { oldString: "missing", newString: "x" } }] },
        { text: "Could not apply the change.", reasoning: "", toolCalls: [] },
      ],
      [{ ok: false, error: "oldString was not found in artwork.ts", source: "current source" }],
    )
    await runAgent(deps, "ses_1", [{ role: "user", content: "edit" }])

    let failed = events.find((event) => event.type === "conversation.tool.failed")
    expect(failed?.properties.error).toBe("oldString was not found in artwork.ts")
    let toolRow = persisted.find((message) => message.role === "tool")
    expect(String(toolRow?.content)).toContain("current source")
  })

  test("successful screenshots inject the image as a user message", async () => {
    let { deps, persisted } = makeDeps(
      [
        { text: "", reasoning: "", toolCalls: [{ id: "call_1", name: "screenshot", arguments: {} }] },
        { text: "Looks balanced.", reasoning: "", toolCalls: [] },
      ],
      [{ ok: true, result: { message: "Screenshot captured", image: "data:image/jpeg;base64,abc", width: 100, height: 150 } }],
    )
    await runAgent(deps, "ses_1", [{ role: "user", content: "check it" }])

    let imageMessage = persisted.find((message) => Array.isArray(message.content))
    expect(imageMessage?.role).toBe("user")
    expect(imageMessage?.content).toEqual([
      { type: "text", text: "Screenshot of the current rendered artwork:" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,abc" } },
    ])
  })

  test("emits reasoning as display events without persisting it", async () => {
    let { deps, events, persisted } = makeDeps(
      [{ text: "Done.", reasoning: "I should consider the palette first.", toolCalls: [] }],
      [],
    )
    await runAgent(deps, "ses_1", [{ role: "user", content: "x" }])
    let reasoning = events.find((event) => event.type === "conversation.reasoning")
    expect(reasoning?.properties.text).toBe("I should consider the palette first.")
    expect(JSON.stringify(persisted)).not.toContain("palette")
  })

  test("retries empty model responses before finishing", async () => {
    let { deps, events } = makeDeps(
      [
        { text: "", reasoning: "", toolCalls: [] },
        { text: "", reasoning: "", toolCalls: [] },
        { text: "Here is the plan.", reasoning: "", toolCalls: [] },
      ],
      [],
    )
    await runAgent(deps, "ses_1", [{ role: "user", content: "do something" }])
    let texts = events.filter((event) => event.type === "conversation.text")
    expect(texts).toHaveLength(1)
    expect(texts[0]?.properties.text).toBe("Here is the plan.")
  })

  test("persists truncated tool arguments as valid JSON", async () => {
    let truncated = '{"content": "unterminated'
    let { deps, persisted } = makeDeps(
      [
        { text: "", reasoning: "", toolCalls: [{ id: "call_1", name: "write", arguments: truncated }] },
        { text: "That did not work.", reasoning: "", toolCalls: [] },
      ],
      [],
    )
    await runAgent(deps, "ses_1", [{ role: "user", content: "x" }])
    let assistant = persisted.find((message) => Array.isArray(message.tool_calls)) as { tool_calls: Array<{ function: { arguments: string } }> }
    expect(assistant.tool_calls[0].function.arguments).toBe("{}")
    expect(() => JSON.parse(assistant.tool_calls[0].function.arguments)).not.toThrow()
  })

  test("ensureJsonArguments passes valid JSON through and replaces garbage", () => {
    expect(ensureJsonArguments('{"a":1}')).toBe('{"a":1}')
    expect(ensureJsonArguments({ a: 1 })).toBe('{"a":1}')
    expect(ensureJsonArguments('{"broken')).toBe("{}")
    expect(ensureJsonArguments(undefined)).toBe("{}")
  })

  test("invalid tool calls fail without executing", async () => {
    let { deps, requests } = makeDeps(
      [
        { text: "", reasoning: "", toolCalls: [{ id: "call_1", name: "delete", arguments: {} }] },
        { text: "ok", reasoning: "", toolCalls: [] },
      ],
      [],
    )
    await runAgent(deps, "ses_1", [{ role: "user", content: "x" }])
    expect(requests).toHaveLength(0)
  })
})
