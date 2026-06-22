export const inferenceConfig = {
  method: "zen" as "zen" | "chatgpt",
  zen: {
    model: "north-mini-code-free",
  },
  chatgpt: {
    model: "gpt-5.5",
  },
} as const

export type InferenceMethod = typeof inferenceConfig.method
