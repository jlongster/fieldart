import { describe, expect, test } from "bun:test"

import { repairDanglingToolCalls } from "../src/session"

describe("repairDanglingToolCalls", () => {
  test("closes tool calls that never received responses", () => {
    let history = [
      { role: "user", content: "make it blue" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "edit", arguments: "{}" } },
          { id: "call_2", type: "function", function: { name: "screenshot", arguments: "{}" } },
        ],
      },
      { role: "tool", tool_call_id: "call_1", name: "edit", content: "Edited artwork.ts successfully" },
      // call_2 dangles: the run was aborted before the screenshot resolved.
      { role: "user", content: "actually make it red" },
    ]
    let repaired = repairDanglingToolCalls(history)
    expect(repaired).toHaveLength(5)
    expect(repaired[3]).toEqual({
      role: "tool",
      tool_call_id: "call_2",
      name: "screenshot",
      content: "The user cancelled this tool call before it completed.",
    })
    expect(repaired[4]).toEqual({ role: "user", content: "actually make it red" })
  })

  test("leaves complete histories untouched and stays deterministic", () => {
    let history = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "", tool_calls: [{ id: "call_1", type: "function", function: { name: "edit", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "call_1", name: "edit", content: "ok" },
      { role: "assistant", content: "done" },
    ]
    expect(repairDanglingToolCalls(history)).toEqual(history)
    expect(repairDanglingToolCalls(repairDanglingToolCalls(history))).toEqual(repairDanglingToolCalls(history))
  })
})
