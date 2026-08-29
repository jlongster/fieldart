import { accountID, clientID, type Tokens, verifyIdentity } from "./chatgpt"
import { createSession, encrypt, userKey } from "./crypto"
import type { UserRegistry } from "../user-registry"

type Status = "pending" | "complete" | "failed"

export type AttemptResult = {
  status: Status
  url: string
  userCode: string
  expiresAt: number
  pollAfterMs: number
  sessionToken?: string
  error?: string
}

class ChatGPTAuthAttempt {
  private status: Status = "pending"
  private nextPoll: number
  private sessionToken?: string
  private error?: string
  private polling?: Promise<AttemptResult>

  private constructor(
    private readonly registry: UserRegistry,
    private readonly secret: string,
    private readonly deviceAuthID: string,
    private readonly userCode: string,
    private readonly interval: number,
    readonly expiresAt: number,
  ) {
    this.nextPoll = Date.now()
  }

  static async create(registry: UserRegistry, secret: string) {
    const response = await fetch("https://auth.openai.com/api/accounts/deviceauth/usercode", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "opencode/fieldart" },
      body: JSON.stringify({ client_id: clientID }),
    })
    if (!response.ok) throw new Error(`OpenAI device authorization failed: ${response.status}`)
    const value = await response.json() as { device_auth_id: string; user_code: string; interval: string }
    const interval = Math.max(Number.parseInt(value.interval) || 5, 1) * 1000 + 3000
    return new ChatGPTAuthAttempt(
      registry, secret, value.device_auth_id, value.user_code, interval, Date.now() + 10 * 60 * 1000,
    )
  }

  result(): AttemptResult {
    return {
      status: this.status,
      url: "https://auth.openai.com/codex/device",
      userCode: this.userCode,
      expiresAt: this.expiresAt,
      pollAfterMs: Math.max(this.nextPoll - Date.now(), 0),
      sessionToken: this.sessionToken,
      error: this.error,
    }
  }

  poll() {
    if (this.status !== "pending" || this.nextPoll > Date.now()) return Promise.resolve(this.result())
    return (this.polling ??= this.exchange().finally(() => { this.polling = undefined }))
  }

  private async exchange() {
    if (this.expiresAt <= Date.now()) return this.fail("OAuth attempt expired")
    this.nextPoll = Date.now() + this.interval
    const response = await fetch("https://auth.openai.com/api/accounts/deviceauth/token", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "opencode/fieldart" },
      body: JSON.stringify({ device_auth_id: this.deviceAuthID, user_code: this.userCode }),
    })
    if (response.status === 403 || response.status === 404) return this.result()
    if (!response.ok) return this.fail(`Device authorization failed: ${response.status}`)
    const code = await response.json() as { authorization_code: string; code_verifier: string }
    const tokenResponse = await fetch("https://auth.openai.com/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "user-agent": "opencode/fieldart" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: code.authorization_code,
        redirect_uri: "https://auth.openai.com/deviceauth/callback",
        client_id: clientID,
        code_verifier: code.code_verifier,
      }),
    })
    if (!tokenResponse.ok) return this.fail(`Token exchange failed: ${tokenResponse.status}`)
    try {
      const tokens = await tokenResponse.json() as Tokens
      const identity = await verifyIdentity(tokens.id_token)
      const userID = await userKey(identity.issuer, identity.subject)
      const credential = await encrypt(this.secret, {
        type: "oauth",
        methodID: "chatgpt-headless",
        access: tokens.access_token,
        refresh: tokens.refresh_token,
        expires: Date.now() + (tokens.expires_in ?? 3600) * 1000,
        accountID: accountID(tokens.id_token, tokens.access_token),
      })
      await (await this.registry.get(userID)).storeCredential(credential)
      this.sessionToken = await createSession(this.secret, userID)
      this.status = "complete"
      return this.result()
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : "OAuth completion failed")
    }
  }

  private fail(error: string) {
    this.status = "failed"
    this.error = error
    return this.result()
  }
}

export class ChatGPTAuthAttempts {
  private readonly attempts = new Map<string, ChatGPTAuthAttempt>()

  constructor(private readonly registry: UserRegistry, private readonly secret: string) {}

  async create() {
    this.prune()
    const id = crypto.randomUUID()
    const attempt = await ChatGPTAuthAttempt.create(this.registry, this.secret)
    this.attempts.set(id, attempt)
    return { attemptID: id, ...attempt.result() }
  }

  async poll(id: string) {
    this.prune()
    const attempt = this.attempts.get(id)
    if (!attempt) throw new Error("OAuth attempt not found")
    return attempt.poll()
  }

  private prune() {
    const now = Date.now()
    for (const [id, attempt] of this.attempts) {
      if (attempt.expiresAt + 60_000 < now) this.attempts.delete(id)
    }
  }
}
