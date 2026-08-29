import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import path from "node:path"

export interface CredentialStorage {
  getCredential(): Promise<string | undefined>
  putCredential(value: string): Promise<void>
}

export class UserStorage implements CredentialStorage {
  readonly filename: string
  private readonly database: Database

  constructor(filename: string) {
    this.filename = filename
    mkdirSync(path.dirname(filename), { recursive: true })
    this.database = new Database(filename, { create: true, readwrite: true })
    this.database.run("PRAGMA journal_mode = WAL")
    this.database.run("PRAGMA busy_timeout = 5000")
    this.database.run(`CREATE TABLE IF NOT EXISTS fieldart_setting (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`)
  }

  async getCredential() {
    const row = this.database.query<{ value: string }, [string]>(
      "SELECT value FROM fieldart_setting WHERE key = ?",
    ).get("chatgpt-credential")
    return row?.value
  }

  async putCredential(value: string) {
    this.database.query(
      "INSERT INTO fieldart_setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    ).run("chatgpt-credential", value)
  }

  latestEventSequence(sessionID: string) {
    const row = this.database.query<{ seq: number }, [string]>(
      "SELECT seq FROM event_sequence WHERE aggregate_id = ?",
    ).get(sessionID)
    return row?.seq
  }

  close() {
    this.database.close()
  }
}
