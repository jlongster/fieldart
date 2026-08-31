export type ToolRequest =
  | { type: "edit"; path: "artwork.js"; oldString: string; newString: string; replaceAll?: boolean }
  | { type: "write"; path: "artwork.js"; content: string }
  | { type: "set_parameters"; changes: Record<string, string | number | boolean> }
  | { type: "screenshot" }

export interface ToolResult {
  message?: string
  path?: string
  patch?: string
  additions?: number
  deletions?: number
  parameters?: Record<string, unknown>
  /** Screenshot JPEG data URL. Injected into the conversation as an image message. */
  image?: string
  width?: number
  height?: number
}

/**
 * Result of asking the browser to run a tool. Failures carry the current
 * artwork.js source so the model can recover without a read tool.
 */
export interface ToolOutcome {
  ok: boolean
  result?: ToolResult
  error?: string
  source?: string
}

const path = {
  type: "string",
  enum: ["artwork.js"],
  description: "The artwork source file path",
}

export const artworkTools = [
  {
    name: "edit",
    description:
      "Replace exact text in artwork.js. Copy oldString exactly from the current file contents in this conversation. The edit fails if oldString is absent or non-unique unless replaceAll is true. Failed edits leave the file unchanged and return the current file contents.",
    parameters: {
      type: "object",
      properties: {
        path,
        oldString: { type: "string", description: "Exact text to replace" },
        newString: { type: "string", description: "Replacement text" },
        replaceAll: { type: "boolean", description: "Replace every occurrence" },
      },
      required: ["path", "oldString", "newString"],
    },
  },
  {
    name: "write",
    description: "Replace the complete contents of artwork.js. Prefer edit for focused changes.",
    parameters: {
      type: "object",
      properties: {
        path,
        content: { type: "string", description: "Complete file contents" },
      },
      required: ["path", "content"],
    },
  },
  {
    name: "screenshot",
    description:
      "Capture the rendered artwork. The image is added to the conversation so you can see it. Use it when visual verification matters: after significant visual changes, or when the user reports that something looks wrong. Use it sparingly; each screenshot adds image tokens.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "set_parameters",
    description:
      "Set current values for the artwork's existing parameters without editing code. Use this whenever a request is covered by a parameter (colors, counts, sizes). Values must match the parameter definitions in artwork.js.",
    parameters: {
      type: "object",
      properties: {
        changes: {
          type: "object",
          description: "Map of parameter name to new value, for example { \"foreground\": \"oklch(40% 0.1 30)\", \"barCount\": 12 }",
        },
      },
      required: ["changes"],
    },
  },
]

export function parseToolCall(name: unknown, args: unknown): ToolRequest {
  let input = typeof args === "string" ? JSON.parse(args) : args
  if (!isRecord(input)) input = {}
  if (name === "write") {
    if (typeof input.content !== "string") throw new Error("write requires a content string")
    return { type: "write", path: "artwork.js", content: input.content }
  }
  if (name === "edit") {
    if (typeof input.oldString !== "string" || typeof input.newString !== "string") {
      throw new Error("edit requires oldString and newString strings")
    }
    return {
      type: "edit",
      path: "artwork.js",
      oldString: input.oldString,
      newString: input.newString,
      ...(input.replaceAll === true ? { replaceAll: true } : {}),
    }
  }
  if (name === "screenshot") return { type: "screenshot" }
  if (name === "set_parameters") {
    let changes = isRecord(input.changes) ? input.changes : undefined
    if (!changes || Object.keys(changes).length === 0) throw new Error("set_parameters requires a changes object")
    let parsed: Record<string, string | number | boolean> = {}
    for (let [key, value] of Object.entries(changes)) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        throw new Error(`Parameter ${key} must be a string, number, or boolean`)
      }
      parsed[key] = value
    }
    return { type: "set_parameters", changes: parsed }
  }
  throw new Error(`Unknown tool: ${String(name)}`)
}

export function toolResultText(request: ToolRequest, result: ToolResult): string {
  if (request.type === "set_parameters") {
    let message = result.message ?? "Parameters updated"
    return result.parameters ? `${message}\nCurrent parameter values: ${JSON.stringify(result.parameters)}` : message
  }
  if (request.type === "screenshot") return "Screenshot captured. The image follows in the next message."
  return result.message ?? (request.type === "edit" ? "Edited artwork.js successfully" : "Wrote artwork.js successfully")
}

/** Model-facing failure text. Includes the current source so the model can recover. */
export function toolFailureText(error: string, source: string | undefined): string {
  if (!source) return `Error: ${error}`
  return `Error: ${error}\n\nThe file was not changed. Current artwork.js:\n\`\`\`js\n${source}\n\`\`\``
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
