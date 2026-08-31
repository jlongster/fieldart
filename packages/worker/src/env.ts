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
  /** Set to "true" in .dev.vars to expose /api/eval/model for the eval harness. */
  EVAL?: string
}
