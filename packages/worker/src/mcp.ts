import type { Env } from "./env"
import artworkApiDefinition from "./artwork-api.generated"
import { parseToolCall, toolFailureText, toolResultText, type ToolOutcome, type ToolRequest } from "./tools"

/**
 * A stateless MCP server over Streamable HTTP. External agents (OpenCode,
 * Claude Code, anything MCP) connect to /mcp and drive a FieldArt tab through
 * its control ID. Only plain JSON responses are used — nothing streams — so
 * no SSE and no MCP session management are needed.
 */
export async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method === "DELETE") return new Response(null, { status: 200 })
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 })
  let body = (await request.json().catch(() => undefined)) as Record<string, unknown> | unknown[] | undefined
  if (Array.isArray(body)) return rpcError(null, -32600, "Batching is not supported")
  if (!body || typeof body !== "object" || typeof body.method !== "string") return rpcError(null, -32600, "Invalid request")
  // Notifications get no response.
  if (body.id === undefined || body.id === null) return new Response(null, { status: 202 })
  let id = body.id as string | number
  let params = isRecord(body.params) ? body.params : {}
  switch (body.method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "fieldart", version: "1.0.0" },
      })
    case "ping":
      return rpcResult(id, {})
    case "tools/list":
      return rpcResult(id, { tools: mcpTools })
    case "tools/call":
      return callTool(env, id, params)
    default:
      return rpcError(id, -32601, `Method not found: ${body.method}`)
  }
}

const controlID = {
  type: "string",
  description: "The artwork's control ID, copied from the FieldArt tab (ctl_…). Routes the call to that tab.",
}

const mcpTools = [
  {
    name: "fieldart_api_reference",
    description:
      "The @fieldnote/art API definition and rules for writing artwork.js. Call this once before reading or editing an artwork.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "fieldart_read",
    description: "Read the current artwork.js source of the connected FieldArt tab.",
    inputSchema: { type: "object", properties: { controlID }, required: ["controlID"] },
  },
  {
    name: "fieldart_edit",
    description:
      "Replace exact text in artwork.js. The edit fails if oldString is absent or non-unique unless replaceAll is true; failures leave the file unchanged and return the current contents. The browser validates and re-renders the artwork immediately.",
    inputSchema: {
      type: "object",
      properties: {
        controlID,
        oldString: { type: "string", description: "Exact text to replace" },
        newString: { type: "string", description: "Replacement text" },
        replaceAll: { type: "boolean", description: "Replace every occurrence" },
      },
      required: ["controlID", "oldString", "newString"],
    },
  },
  {
    name: "fieldart_write",
    description: "Replace the complete contents of artwork.js. Prefer fieldart_edit for focused changes.",
    inputSchema: {
      type: "object",
      properties: { controlID, content: { type: "string", description: "Complete file contents" } },
      required: ["controlID", "content"],
    },
  },
  {
    name: "fieldart_set_parameters",
    description:
      "Set current values for the artwork's existing parameters without editing code. Values must match the parameter definitions in artwork.js.",
    inputSchema: {
      type: "object",
      properties: {
        controlID,
        changes: { type: "object", description: 'Map of parameter name to new value, for example { "barCount": 12 }' },
      },
      required: ["controlID", "changes"],
    },
  },
  {
    name: "fieldart_screenshot",
    description: "Capture the rendered artwork as an image. Use it to visually verify changes.",
    inputSchema: { type: "object", properties: { controlID }, required: ["controlID"] },
  },
]

async function callTool(env: Env, id: string | number, params: Record<string, unknown>): Promise<Response> {
  let name = typeof params.name === "string" ? params.name : ""
  let args = isRecord(params.arguments) ? params.arguments : {}
  if (name === "fieldart_api_reference") {
    return toolText(id, `The @fieldnote/art TypeScript API definition. artwork.js itself is plain JavaScript executed as an ES module; import only from '@fieldnote/art'.\n\n\`\`\`ts\n${artworkApiDefinition}\n\`\`\``)
  }
  let control = typeof args.controlID === "string" ? args.controlID.trim() : ""
  if (!control) return toolError(id, "controlID is required. Copy it from the FieldArt tab's external agent panel.")
  let toolRequest: ToolRequest | { type: "read"; path: "artwork.js" }
  try {
    if (name === "fieldart_read") toolRequest = { type: "read", path: "artwork.js" }
    else if (name === "fieldart_edit") toolRequest = parseToolCall("edit", args)
    else if (name === "fieldart_write") toolRequest = parseToolCall("write", args)
    else if (name === "fieldart_set_parameters") toolRequest = parseToolCall("set_parameters", args)
    else if (name === "fieldart_screenshot") toolRequest = parseToolCall("screenshot", args)
    else return rpcError(id, -32602, `Unknown tool: ${name}`)
  } catch (error) {
    return toolError(id, error instanceof Error ? error.message : "Invalid tool arguments")
  }
  let stub = env.SESSION.get(env.SESSION.idFromName(control))
  let response = await stub.fetch(`https://session/tool?session=${encodeURIComponent(control)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(toolRequest),
  })
  let outcome = (await response.json().catch(() => undefined)) as ToolOutcome | undefined
  if (!outcome) return toolError(id, "The FieldArt session did not answer")
  if (!outcome.ok) return toolError(id, toolFailureText(outcome.error ?? "Artwork tool failed", outcome.source))
  let result = (outcome.result ?? {}) as Record<string, unknown>
  if (toolRequest.type === "read") {
    let content = typeof result.content === "string" ? result.content : ""
    return toolText(id, `Current artwork.js:\n\`\`\`js\n${content}\n\`\`\``)
  }
  if (toolRequest.type === "screenshot") {
    let image = typeof result.image === "string" ? result.image : ""
    let match = image.match(/^data:([^;]+);base64,(.+)$/)
    if (!match) return toolError(id, "The screenshot could not be captured")
    return rpcResult(id, { content: [{ type: "image", data: match[2], mimeType: match[1] }] })
  }
  return toolText(id, toolResultText(toolRequest, outcome.result ?? {}))
}

function toolText(id: string | number, text: string): Response {
  return rpcResult(id, { content: [{ type: "text", text }] })
}

function toolError(id: string | number, text: string): Response {
  return rpcResult(id, { content: [{ type: "text", text }], isError: true })
}

function rpcResult(id: string | number, result: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id, result })
}

function rpcError(id: string | number | null, code: number, message: string): Response {
  return Response.json({ jsonrpc: "2.0", id, error: { code, message } })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
