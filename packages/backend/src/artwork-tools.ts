export * as ArtworkTools from "./artwork-tools"

import { Effect, Layer, Schema } from "effect"
import { ToolFailure } from "@opencode-ai/llm"
import { ApplicationTools } from "@opencode-ai/core/tool/application-tools"
import { Tool } from "@opencode-ai/core/tool/tool"

export type Request =
  | { type: "read"; path: string }
  | { type: "edit"; path: string; oldString: string; newString: string; replaceAll?: boolean }
  | { type: "write"; path: string; content: string }

export type Execute = (sessionID: string, request: Request) => Promise<{ content?: string; message?: string; path?: string; patch?: string; additions?: number; deletions?: number; validationError?: string }>

const Path = Schema.Literal("artwork.ts").annotate({ description: "The artwork source file path" })

export const layer = (execute: Execute) =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const tools = yield* ApplicationTools.Service
      const run = (sessionID: string, request: Request) =>
        Effect.tryPromise({
          try: () => execute(sessionID, request),
          catch: (error) => new ToolFailure({ message: error instanceof Error ? error.message : "Artwork tool failed" }),
        })
      yield* tools.register({
        read: Tool.make({
          description: "Read the current FieldArt source file. Read artwork.ts before editing it.",
          input: Schema.Struct({ path: Path }),
          output: Schema.String,
          execute: (input, context) =>
            run(context.sessionID, { type: "read", path: input.path }).pipe(
              Effect.flatMap((result) => result.content === undefined
                ? Effect.fail(new ToolFailure({ message: "The browser returned no artwork source" }))
                : Effect.succeed(result.content)),
            ),
        }),
        edit: Tool.make({
          description: "Replace exact text in artwork.ts. Read the file first and copy oldString exactly. The edit fails if oldString is absent or non-unique unless replaceAll is true.",
          input: Schema.Struct({
            path: Path,
            oldString: Schema.String.annotate({ description: "Exact text to replace" }),
            newString: Schema.String.annotate({ description: "Replacement text" }),
            replaceAll: Schema.Boolean.pipe(Schema.optional).annotate({ description: "Replace every occurrence" }),
          }),
          output: Schema.Struct({
            message: Schema.String,
            path: Path,
            patch: Schema.String,
            additions: Schema.Number,
            deletions: Schema.Number,
            validationError: Schema.String.pipe(Schema.optional),
          }),
          toModelOutput: ({ output }) => [{
            type: "text",
            text: output.validationError
              ? `${output.message}\n\nThe edit was applied, but artwork.ts failed validation: ${output.validationError}\nRead the updated file and repair the validation error.`
              : output.message,
          }],
          execute: (input, context) =>
            run(context.sessionID, { type: "edit", ...input }).pipe(
              Effect.flatMap((result) =>
                result.patch === undefined || result.additions === undefined || result.deletions === undefined
                  ? Effect.fail(new ToolFailure({ message: "The browser returned no edit result" }))
                  : Effect.succeed({
                      message: result.message ?? "Edited artwork.ts successfully",
                      path: "artwork.ts" as const,
                      patch: result.patch,
                      additions: result.additions,
                      deletions: result.deletions,
                      validationError: result.validationError,
                    }),
              ),
            ),
        }),
        write: Tool.make({
          description: "Replace the complete contents of artwork.ts. Prefer edit for focused changes.",
          input: Schema.Struct({ path: Path, content: Schema.String.annotate({ description: "Complete file contents" }) }),
          output: Schema.Struct({ message: Schema.String, validationError: Schema.String.pipe(Schema.optional) }),
          toModelOutput: ({ output }) => [{
            type: "text",
            text: output.validationError
              ? `${output.message}\n\nThe write was applied, but artwork.ts failed validation: ${output.validationError}\nRead the updated file and repair the validation error.`
              : output.message,
          }],
          execute: (input, context) =>
            run(context.sessionID, { type: "write", ...input }).pipe(
              Effect.map((result) => ({
                message: result.message ?? "Wrote artwork.ts successfully",
                validationError: result.validationError,
              })),
            ),
        }),
      })
    }),
  )
