import { Effect, Layer, Schema } from "effect"
import { SystemContext } from "@opencode-ai/core/system-context"
import { SystemContextRegistry } from "@opencode-ai/core/system-context/registry"
import artworkApiDefinition from "./artwork-api.generated"

const instructions = `You edit the current FieldArt artwork to satisfy the user's requests.

WORKFLOW
- Do not ask follow-up questions. Make the best reasonable interpretation of the request.
- The artwork is the file artwork.ts.
- Always read artwork.ts before changing it.
- Use edit for focused exact replacements and write only when a complete rewrite is necessary.
- Tool changes execute and validate in the browser. If a tool reports a validation error, correct the file with another tool call.
- Finish with a brief summary after the requested change has been applied.

SOURCE RULES
- Statically import only from '@fieldnote/art'. Never use dynamic import, browser APIs, network APIs, packages, or external assets.
- Default-export defineArtwork({ id, parameters, create(frame) }) or defineArtwork({ id, parameters, setup(frame) }).
- create/render must synchronously return a Scene. Keep rendering deterministic and reasonably fast.
- Preserve useful parameters and stable element IDs unless the request makes them obsolete.
- Use frame.seed and randomFor(seed, ...stableAddressParts) for randomness.
- World coordinates are isotropic and normally centered at { x: 0, y: 0 }. For coordinates from 0 through 1, frame around { x: 0.5, y: 0.5 }.

@fieldnote/art TYPESCRIPT API DEFINITION
\`\`\`ts
${artworkApiDefinition}
\`\`\``

export const layer = Layer.effectDiscard(
  SystemContextRegistry.Service.use((registry) =>
    registry.register({
      key: SystemContext.Key.make("fieldart/instructions"),
      load: Effect.succeed(
        SystemContext.make({
          key: SystemContext.Key.make("fieldart/instructions"),
          codec: Schema.toCodecJson(Schema.String),
          load: Effect.succeed(instructions),
          baseline: String,
          update: (_previous, current) => current,
        }),
      ),
    }),
  ),
)
