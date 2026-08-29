export const inferenceConfig = {
  method: process.env.FIELDART_INFERENCE === "chatgpt" ? "chatgpt" as const : "zen" as const,
  zen: {
    model: process.env.FIELDART_ZEN_MODEL ?? "north-mini-code-free",
  },
  chatgpt: {
    model: process.env.FIELDART_CHATGPT_MODEL ?? "gpt-5.5",
  },
} as const

export type InferenceMethod = typeof inferenceConfig.method
