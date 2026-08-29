import { describe, expect, it } from "bun:test"
import { Effect, Layer } from "effect"
import { Tool } from "@opencode-ai/core/tool/tool"
import { ApplicationTools } from "@opencode-ai/core/tool/application-tools"
import { ArtworkTools } from "../src/artwork-tools"

describe("FieldArt tools", () => {
  it("accepts and encodes a browser edit patch result", async () => {
    const applications = ApplicationTools.layer
    const runtime = Layer.mergeAll(
      applications,
      ArtworkTools.layer(async () => ({
        message: "Edited artwork.ts successfully",
        path: "artwork.ts",
        patch: "--- artwork.ts\n+++ artwork.ts\n@@ -1 +1 @@\n-red\n+blue\n",
        additions: 1,
        deletions: 1,
        validationError: "circle is not defined",
      })).pipe(Layer.provide(applications)),
    )
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const service = yield* ApplicationTools.Service
          const edit = service.entries().get("edit")!.tool
          return yield* Tool.settle(
            edit,
            { id: "call_1" as never, name: "edit", input: { path: "artwork.ts", oldString: "red", newString: "blue" } },
            { sessionID: "ses_test" as never, agent: "build" as never, assistantMessageID: "msg_test" as never, toolCallID: "call_1" },
          )
        }).pipe(Effect.provide(runtime)),
      ),
    )
    expect(result.structured).toEqual({
      message: "Edited artwork.ts successfully",
      path: "artwork.ts",
      patch: "--- artwork.ts\n+++ artwork.ts\n@@ -1 +1 @@\n-red\n+blue\n",
      additions: 1,
      deletions: 1,
      validationError: "circle is not defined",
    })
    expect(result.content).toEqual([{
      type: "text",
      text: "Edited artwork.ts successfully\n\nThe edit was applied, but artwork.ts failed validation: circle is not defined\nRead the updated file and repair the validation error.",
    }])
  })
})
