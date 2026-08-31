import type { ModelDelta, ModelResult, ToolCall } from "./model"
import { parseToolCall, toolFailureText, toolResultText, type ToolOutcome, type ToolRequest } from "./tools"

export type Message = Record<string, unknown>

/**
 * Everything the agent loop needs from its host. The loop itself is pure: it
 * owns conversation mechanics and event semantics but performs no I/O of its
 * own, so it runs identically inside the Durable Object, unit tests, and the
 * eval harness.
 */
export interface AgentDeps {
  callModel(messages: Message[], onDelta: ModelDelta): Promise<ModelResult>
  executeTool(request: ToolRequest): Promise<ToolOutcome>
  emit(type: string, properties: Record<string, unknown>): void
  /** Persist a history message durably. The loop also appends it to `messages`. */
  persist(message: Message): void
  isAborted(): boolean
}

export const maxSteps = 24

/**
 * Run one prompt to completion: alternate model calls and tool executions
 * until the model answers without tool calls. The caller has already appended
 * (and persisted) the anchor and user messages.
 */
export async function runAgent(deps: AgentDeps, sessionID: string, messages: Message[]): Promise<void> {
  let push = (message: Message) => {
    messages.push(message)
    deps.persist(message)
  }
  let assistantMessageID = newID("msg")
  deps.emit("conversation.assistant", { sessionID, assistantMessageID })
  let emptyTurns = 0
  for (let step = 0; step < maxSteps; step++) {
    if (deps.isAborted()) return
    let textID = newID("txt")
    let reasoningID = newID("rsn")
    let result = await deps.callModel(messages, (delta, channel) => {
      if (channel === "reasoning") deps.emit("conversation.reasoning.delta", { sessionID, assistantMessageID, reasoningID, delta })
      else deps.emit("conversation.text.delta", { sessionID, assistantMessageID, textID, delta })
    })
    if (deps.isAborted()) return
    // Completely empty responses are transient model flakes; retry before
    // silently finishing the turn with nothing.
    if (result.text.length === 0 && result.toolCalls.length === 0 && ++emptyTurns <= 2) continue
    if (result.reasoning.length > 0) {
      // Reasoning is displayed but never enters model history.
      deps.emit("conversation.reasoning", { sessionID, assistantMessageID, reasoningID, text: result.reasoning })
    }
    if (result.text.length > 0) {
      deps.emit("conversation.text", { sessionID, assistantMessageID, textID, text: result.text })
    }
    if (result.toolCalls.length === 0) {
      push({ role: "assistant", content: result.text })
      return
    }
    push({
      role: "assistant",
      content: result.text,
      tool_calls: result.toolCalls.map((call) => ({
        id: call.id,
        type: "function",
        // Arguments must be valid JSON or replaying history fails validation
        // forever. Truncated streams are replaced; the tool error already
        // tells the model its call did not go through.
        function: { name: call.name, arguments: ensureJsonArguments(call.arguments) },
      })),
    })
    for (let call of result.toolCalls) {
      if (deps.isAborted()) return
      await runTool(deps, sessionID, assistantMessageID, push, call)
    }
  }
  throw new Error(`The model did not finish within ${maxSteps} steps`)
}

async function runTool(deps: AgentDeps, sessionID: string, assistantMessageID: string, push: (message: Message) => void, call: ToolCall) {
  let callID = call.id
  let toolMessage = (content: string) => ({ role: "tool", tool_call_id: call.id, name: call.name, content })
  let request: ToolRequest
  try {
    request = parseToolCall(call.name, call.arguments)
  } catch (error) {
    let message = error instanceof Error ? error.message : "Invalid tool call"
    deps.emit("conversation.tool.failed", { sessionID, assistantMessageID, callID, tool: call.name, error: message })
    push(toolMessage(`Error: ${message}`))
    return
  }
  deps.emit("conversation.tool.called", { sessionID, assistantMessageID, callID, tool: request.type, input: request })
  let outcome = await deps.executeTool(request)
  if (outcome.ok && outcome.result) {
    let content = toolResultText(request, outcome.result)
    deps.emit("conversation.tool.success", { sessionID, assistantMessageID, callID, content, structured: outcome.result })
    push(toolMessage(content))
    if (request.type === "screenshot" && typeof outcome.result.image === "string") {
      // The model is multimodal: the captured frame goes straight into the
      // conversation as an image message.
      push({
        role: "user",
        content: [
          { type: "text", text: "Screenshot of the current rendered artwork:" },
          { type: "image_url", image_url: { url: outcome.result.image } },
        ],
      })
    }
    return
  }
  let error = outcome.error ?? "Artwork tool failed"
  deps.emit("conversation.tool.failed", { sessionID, assistantMessageID, callID, tool: request.type, error })
  push(toolMessage(toolFailureText(error, outcome.source)))
}

/** Serialize tool call arguments to a guaranteed-valid JSON string. */
export function ensureJsonArguments(value: unknown): string {
  if (typeof value !== "string") return JSON.stringify(value ?? {})
  try {
    JSON.parse(value)
    return value
  } catch {
    return "{}"
  }
}

function newID(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`
}
