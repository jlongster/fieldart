export type FileRequest =
  | { type: "read"; path: "artwork.ts" }
  | { type: "edit"; path: "artwork.ts"; oldString: string; newString: string; replaceAll?: boolean }
  | { type: "write"; path: "artwork.ts"; content: string }

export interface FileResult {
  content?: string
  message?: string
  path?: string
  patch?: string
  additions?: number
  deletions?: number
  validationError?: string
}

const path = {
  type: "string",
  enum: ["artwork.ts"],
  description: "The artwork source file path",
}

export const artworkTools = [
  {
    name: "read",
    description: "Read the current FieldArt source file. Read artwork.ts before editing it.",
    parameters: {
      type: "object",
      properties: { path },
      required: ["path"],
    },
  },
  {
    name: "edit",
    description:
      "Replace exact text in artwork.ts. Read the file first and copy oldString exactly. The edit fails if oldString is absent or non-unique unless replaceAll is true.",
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
    description: "Replace the complete contents of artwork.ts. Prefer edit for focused changes.",
    parameters: {
      type: "object",
      properties: {
        path,
        content: { type: "string", description: "Complete file contents" },
      },
      required: ["path", "content"],
    },
  },
]

export function parseToolCall(name: unknown, args: unknown): FileRequest {
  let input = typeof args === "string" ? JSON.parse(args) : args
  if (!isRecord(input)) input = {}
  if (name === "read") return { type: "read", path: "artwork.ts" }
  if (name === "write") {
    if (typeof input.content !== "string") throw new Error("write requires a content string")
    return { type: "write", path: "artwork.ts", content: input.content }
  }
  if (name === "edit") {
    if (typeof input.oldString !== "string" || typeof input.newString !== "string") {
      throw new Error("edit requires oldString and newString strings")
    }
    return {
      type: "edit",
      path: "artwork.ts",
      oldString: input.oldString,
      newString: input.newString,
      ...(input.replaceAll === true ? { replaceAll: true } : {}),
    }
  }
  throw new Error(`Unknown tool: ${String(name)}`)
}

export function toolResultText(request: FileRequest, result: FileResult): string {
  if (request.type === "read") {
    if (result.content === undefined) throw new Error("The browser returned no artwork source")
    return result.content
  }
  let message = result.message ?? (request.type === "edit" ? "Edited artwork.ts successfully" : "Wrote artwork.ts successfully")
  if (!result.validationError) return message
  let action = request.type === "edit" ? "edit" : "write"
  return `${message}\n\nThe ${action} was applied, but artwork.ts failed validation: ${result.validationError}\nRead the updated file and repair the validation error.`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
