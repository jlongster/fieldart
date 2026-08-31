import { describe, expect, test } from "bun:test"

import { parseToolCall, toolFailureText, toolResultText } from "../src/tools"

describe("parseToolCall", () => {
  test("parses edit calls with JSON string arguments", () => {
    expect(parseToolCall("edit", JSON.stringify({ oldString: "a", newString: "b", replaceAll: true }))).toEqual({
      type: "edit",
      path: "artwork.js",
      oldString: "a",
      newString: "b",
      replaceAll: true,
    })
  })

  test("parses write calls", () => {
    expect(parseToolCall("write", { content: "source" })).toEqual({ type: "write", path: "artwork.js", content: "source" })
  })

  test("parses screenshot calls", () => {
    expect(parseToolCall("screenshot", {})).toEqual({ type: "screenshot" })
  })

  test("parses set_parameters calls", () => {
    expect(parseToolCall("set_parameters", { changes: { foreground: "oklch(40% 0.1 30)", barCount: 9, sweep: true } })).toEqual({
      type: "set_parameters",
      changes: { foreground: "oklch(40% 0.1 30)", barCount: 9, sweep: true },
    })
  })

  test("rejects unknown and removed tools and invalid input", () => {
    expect(() => parseToolCall("read", { path: "artwork.js" })).toThrow("Unknown tool: read")
    expect(() => parseToolCall("edit", { oldString: "a" })).toThrow("edit requires oldString and newString strings")
    expect(() => parseToolCall("write", {})).toThrow("write requires a content string")
    expect(() => parseToolCall("set_parameters", { changes: {} })).toThrow("set_parameters requires a changes object")
    expect(() => parseToolCall("set_parameters", { changes: { key: { nested: true } } })).toThrow("Parameter key must be a string, number, or boolean")
  })
})

describe("tool result text", () => {
  test("summarizes edits", () => {
    let request = { type: "edit", path: "artwork.js", oldString: "a", newString: "b" } as const
    expect(toolResultText(request, { message: "Edited artwork.js successfully" })).toBe("Edited artwork.js successfully")
  })

  test("includes current parameter values for set_parameters", () => {
    let request = { type: "set_parameters", changes: { barCount: 9 } } as const
    expect(toolResultText(request, { message: "Parameters updated", parameters: { barCount: 9 } })).toBe(
      'Parameters updated\nCurrent parameter values: {"barCount":9}',
    )
  })

  test("failure text embeds the current source when available", () => {
    expect(toolFailureText("oldString was not found in artwork.js", "let a = 1")).toContain("Current artwork.js:\n```js\nlet a = 1\n```")
    expect(toolFailureText("boom", undefined)).toBe("Error: boom")
  })
})
