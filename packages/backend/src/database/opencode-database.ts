import { Effect, Layer } from "effect"
import { sql } from "drizzle-orm"
import { EffectDrizzleSqlite } from "@opencode-ai/effect-drizzle-sqlite"
import { DatabaseMigration } from "@opencode-ai/core/database/migration"
import schema from "@opencode-ai/core/database/schema.gen"
import { migrations } from "@opencode-ai/core/database/migration.gen"
import { Database } from "@opencode-ai/core/database/database"
import * as SqliteClient from "@effect/sql-sqlite-bun/SqliteClient"

export const layer = (filename: string) =>
  Layer.effect(
    Database.Service,
    Effect.gen(function* () {
      const db = yield* EffectDrizzleSqlite.makeWithDefaults()
      yield* db.run("PRAGMA busy_timeout = 5000")
      const initialized = yield* db.all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'migration'",
      )
      if (initialized.length === 0) {
        yield* db.transaction((tx: any) =>
          Effect.gen(function* () {
            yield* schema.up(tx)
            yield* tx.run("CREATE TABLE migration (id TEXT PRIMARY KEY, time_completed INTEGER NOT NULL)")
            for (const migration of migrations) {
              yield* tx.run(sql`INSERT INTO migration (id, time_completed) VALUES (${migration.id}, ${Date.now()})`)
            }
          }),
        )
      } else {
        yield* DatabaseMigration.apply(db)
      }
      return Database.Service.of({ db })
    }).pipe(Effect.orDie),
  ).pipe(Layer.provide(SqliteClient.layer({ filename })))
