import { describe, expect, test } from "bun:test"

import type { Env } from "../src/env"
import { gatewayProviderFor, nestTools, providerBody, providerRequest } from "../src/provider"

const env = {
  AI_MODEL: "deepseek/deepseek-v4-flash-vision-exp",
  AI_GATEWAY: "fieldart",
  CF_ACCOUNT_ID: "abc123",
  AI_GATEWAY_TOKEN: "cfut_token",
} as unknown as Env

describe("gateway providers", () => {
  test("detects provider-prefixed models and leaves binding models alone", () => {
    expect(gatewayProviderFor("deepseek/deepseek-v4-flash-vision-exp")).toBe("deepseek")
    expect(gatewayProviderFor("@cf/moonshotai/kimi-k2.6")).toBeUndefined()
    expect(gatewayProviderFor("openai/gpt-5.6-luna")).toBeUndefined()
  })

  test("builds the gateway endpoint with auth headers", () => {
    let { url, headers, model } = providerRequest(env, "deepseek")
    expect(url).toBe("https://gateway.ai.cloudflare.com/v1/abc123/fieldart/deepseek/chat/completions")
    expect(headers["cf-aig-authorization"]).toBe("Bearer cfut_token")
    expect(model).toBe("deepseek-v4-flash-vision-exp")
    expect(headers.authorization).toBeUndefined()
  })

  test("names the BYOK alias when configured", () => {
    let { headers } = providerRequest({ ...env, AI_GATEWAY_BYOK_ALIAS: "fieldart" } as unknown as Env, "deepseek")
    expect(headers["cf-aig-byok-alias"]).toBe("fieldart")
  })

  test("uses a direct provider key when configured", () => {
    let { headers } = providerRequest({ ...env, DEEPSEEK_API_KEY: "sk-x" } as unknown as Env, "deepseek")
    expect(headers.authorization).toBe("Bearer sk-x")
  })

  test("requires gateway configuration", () => {
    expect(() => providerRequest({ ...env, CF_ACCOUNT_ID: undefined } as unknown as Env, "deepseek")).toThrow(/CF_ACCOUNT_ID/)
  })

  test("raises max_tokens so thinking leaves room for the answer", () => {
    let body = providerBody(env, { max_tokens: 16384 }, "deepseek-v4-flash-vision-exp")
    expect(body.max_tokens).toBe(32768)
    expect(providerBody(env, { max_tokens: 65536 }, "m").max_tokens).toBe(65536)
    expect(body.thinking).toBeUndefined()
    expect(body.reasoning_effort).toBeUndefined()
  })

  test("maps reasoning effort onto DeepSeek's thinking controls", () => {
    let low = providerBody({ ...env, AI_REASONING_EFFORT: "low" } as unknown as Env, {}, "m")
    expect(low.reasoning_effort).toBe("low")
    let none = providerBody({ ...env, AI_REASONING_EFFORT: "none" } as unknown as Env, {}, "m")
    expect(none.thinking).toEqual({ type: "disabled" })
    expect(none.reasoning_effort).toBeUndefined()
  })

  test("nests flat tools into the OpenAI shape", () => {
    expect(nestTools([{ name: "edit", description: "d", parameters: {} }])).toEqual([
      { type: "function", function: { name: "edit", description: "d", parameters: {} } },
    ])
    let nested = [{ type: "function", function: { name: "edit" } }]
    expect(nestTools(nested)).toEqual(nested)
  })
})
