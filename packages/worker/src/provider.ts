import type { Env } from "./env"

/**
 * Providers reached through the AI Gateway's BYOK passthrough instead of the
 * Workers AI binding. Model ids use a `provider/model` prefix, for example
 * `deepseek/deepseek-v4-flash-vision-exp`.
 */
const gatewayProviders = new Set(["deepseek"])

export function gatewayProviderFor(model: string): string | undefined {
  let prefix = model.split("/")[0]
  return gatewayProviders.has(prefix) ? prefix : undefined
}

/**
 * Run one model request, routing to the Workers AI binding or a gateway
 * provider endpoint. Returns a ReadableStream of SSE bytes when streaming,
 * otherwise the parsed JSON body — both shapes model.ts already handles.
 */
export async function executeModel(env: Env, inputs: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
  let provider = gatewayProviderFor(env.AI_MODEL)
  if (!provider) {
    let options: Record<string, unknown> = {}
    if (signal) options.signal = signal
    if (env.AI_GATEWAY) options.gateway = { id: env.AI_GATEWAY }
    let bindingInputs = { ...inputs, ...(env.AI_REASONING_EFFORT ? { reasoning_effort: env.AI_REASONING_EFFORT } : {}) }
    return env.AI.run(env.AI_MODEL, bindingInputs, options)
  }
  let { url, headers, model } = providerRequest(env, provider)
  let body = providerBody(env, inputs, model)
  let response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal })
  if (!response.ok) throw new Error(`${provider} request failed (${response.status}): ${(await response.text()).slice(0, 300)}`)
  if (inputs.stream === true && response.body) return response.body
  return response.json()
}

export function providerBody(env: Env, inputs: Record<string, unknown>, model: string): Record<string, unknown> {
  let body: Record<string, unknown> = { ...inputs, model, tools: nestTools(inputs.tools) }
  // Reasoning tokens count inside max_tokens; give thinking room for the answer.
  if (typeof body.max_tokens === "number") body.max_tokens = Math.max(body.max_tokens, 32768)
  // DeepSeek thinks at effort "high" by default. "none" disables thinking;
  // other values pass through as the OpenAI-style reasoning effort.
  if (env.AI_REASONING_EFFORT === "none") body.thinking = { type: "disabled" }
  else if (env.AI_REASONING_EFFORT) body.reasoning_effort = env.AI_REASONING_EFFORT
  return body
}

export function providerRequest(env: Env, provider: string): { url: string; headers: Record<string, string>; model: string } {
  if (!env.CF_ACCOUNT_ID || !env.AI_GATEWAY) {
    throw new Error("Gateway providers require CF_ACCOUNT_ID and AI_GATEWAY to be configured")
  }
  let model = env.AI_MODEL.slice(provider.length + 1)
  let headers: Record<string, string> = { "content-type": "application/json" }
  // Authenticated gateway token; with a BYOK key stored in the gateway, this
  // is the only credential needed. A direct provider key overrides BYOK.
  if (env.AI_GATEWAY_TOKEN) headers["cf-aig-authorization"] = `Bearer ${env.AI_GATEWAY_TOKEN}`
  // Selects which stored BYOK key to use when it is saved under a non-default alias.
  if (env.AI_GATEWAY_BYOK_ALIAS) headers["cf-aig-byok-alias"] = env.AI_GATEWAY_BYOK_ALIAS
  if (provider === "deepseek" && env.DEEPSEEK_API_KEY) headers["authorization"] = `Bearer ${env.DEEPSEEK_API_KEY}`
  return {
    url: `https://gateway.ai.cloudflare.com/v1/${env.CF_ACCOUNT_ID}/${env.AI_GATEWAY}/${provider}/chat/completions`,
    headers,
    model,
  }
}

/** Workers AI accepts flat tool definitions; OpenAI-compatible providers require the nested shape. */
export function nestTools(tools: unknown): unknown {
  if (!Array.isArray(tools)) return tools
  return tools.map((tool) =>
    tool && typeof tool === "object" && !("function" in tool) ? { type: "function", function: tool } : tool,
  )
}
