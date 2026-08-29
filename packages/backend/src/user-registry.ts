import { createHash } from "node:crypto"
import path from "node:path"
import { UserRuntime } from "./user-runtime"

export class UserRegistry {
  private readonly users = new Map<string, { runtime: Promise<UserRuntime>; lastUsed: number }>()
  private readonly sweep: ReturnType<typeof setInterval>
  private sweeping = false

  constructor(private readonly dataDirectory: string, private readonly secret: string) {
    this.sweep = setInterval(() => void this.evictIdle(), 60_000)
    this.sweep.unref()
  }

  get(userID: string) {
    let entry = this.users.get(userID)
    if (!entry) {
      entry = { runtime: Promise.resolve(new UserRuntime(this.filename(userID), this.secret)), lastUsed: Date.now() }
      this.users.set(userID, entry)
    }
    entry.lastUsed = Date.now()
    return entry.runtime
  }

  async dispose() {
    clearInterval(this.sweep)
    await Promise.all([...this.users.values()].map(async (entry) => (await entry.runtime).dispose()))
    this.users.clear()
  }

  async closeSockets() {
    for (const entry of this.users.values()) (await entry.runtime).closeSockets()
  }

  private filename(userID: string) {
    const hash = createHash("sha256").update(userID).digest("hex")
    return path.join(this.dataDirectory, "users", `${hash}.sqlite`)
  }

  private async evictIdle() {
    if (this.sweeping) return
    this.sweeping = true
    try {
      const cutoff = Date.now() - Number.parseInt(process.env.FIELDART_RUNTIME_IDLE_MS ?? "900000", 10)
      for (const [userID, entry] of this.users) {
        if (entry.lastUsed > cutoff) continue
        const runtime = await entry.runtime
        if (this.users.get(userID) !== entry || entry.lastUsed > cutoff || !runtime.isIdle()) continue
        this.users.delete(userID)
        await runtime.dispose()
      }
    } finally {
      this.sweeping = false
    }
  }
}
