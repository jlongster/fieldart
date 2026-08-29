import { describe, expect, test } from "bun:test"

import { parseToolCall, toolResultText } from "../src/tools"

describe("parseToolCall", () => {
  test("parses read calls", () => {
    expect(parseToolCall("read", { path: "artwork.ts" })).toEqual({ type: "read", path: "artwork.ts" })
  })

  test("parses edit calls with JSON string arguments", () => {
    expect(parseToolCall("edit", JSON.stringify({ oldString: "a", newString: "b", replaceAll: true }))).toEqual({
      type: "edit",
      path: "artwork.ts",
      oldString: "a",
      newString: "b",
      replaceAll: true,
    })
  })

  test("parses write calls", () => {
    expect(parseToolCall("write", { content: "source" })).toEqual({ type: "write", path: "artwork.ts", content: "source" })
  })

  test("rejects unknown tools and invalid input", () => {
    expect(() => parseToolCall("delete", {})).toThrow("Unknown tool: delete")
    expect(() => parseToolCall("edit", { oldString: "a" })).toThrow("edit requires oldString and newString strings")
    expect(() => parseToolCall("write", {})).toThrow("write requires a content string")
  })
})

describe("toolResultText", () => {
  test("returns file content for reads", () => {
    expect(toolResultText({ type: "read", path: "artwork.ts" }, { content: "source" })).toBe("source")
    expect(() => toolResultText({ type: "read", path: "artwork.ts" }, {})).toThrow("The browser returned no artwork source")
  })

  test("summarizes edits and surfaces validation errors", () => {
    let request = { type: "edit", path: "artwork.ts", oldString: "a", newString: "b" } as const
    expect(toolResultText(request, { message: "Edited artwork.ts successfully" })).toBe("Edited artwork.ts successfully")
    expect(toolResultText(request, { validationError: "x is undefined" })).toContain("failed validation: x is undefined")
  })
})
