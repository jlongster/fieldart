export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>
}

export interface Env {
  AI: AiBinding
  ASSETS: Fetcher
  SESSION: DurableObjectNamespace
  AI_MODEL: string
  AI_GATEWAY?: string
  /** Optional reasoning effort for models with graduated thinking (glm: low/high/max). */
  AI_REASONING_EFFORT?: string
  /** Gateway auth token for direct HTTP calls to gateway provider endpoints (BYOK). Secret; set via .dev.vars or wrangler secret. */
  AI_GATEWAY_TOKEN?: string
  /** Cloudflare account id; needed to build gateway provider URLs. */
  CF_ACCOUNT_ID?: string
  /** BYOK key alias in the gateway, when stored under a non-default alias. */
  AI_GATEWAY_BYOK_ALIAS?: string
  /** Optional DeepSeek key sent per-request; unnecessary when the key is stored in the gateway (BYOK). */
  DEEPSEEK_API_KEY?: string
  /** Set to "true" in .dev.vars to expose /api/eval/model for the eval harness. */
  EVAL?: string
}
