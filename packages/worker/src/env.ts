export interface AiBinding {
  run(model: string, inputs: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>
}

export interface Env {
  AI: AiBinding
  ASSETS: Fetcher
  SESSION: DurableObjectNamespace
  AI_MODEL: string
  AI_GATEWAY?: string
}
