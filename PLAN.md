# Conversation ↔ Code Architecture Plan

How the AI conversation interacts with the artwork source, and the work to make
it effective. Written after the Cloudflare refactor (Worker + Durable Objects +
Workers AI, `@cf/openai/gpt-oss-120b`).

## Current topology (context)

```
User prompt ─► /api/prompt ─► ArtworkSession DO (agent loop, history, events)
                                   │  ▲
                            tools over WebSocket
                                   ▼  │
                            Browser tab = source of truth
                            artwork.ts in Jotai state ─► URL (compressed)
                            validation = load module + render in worker
```

Hard constraint: workerd cannot execute dynamic code (no `eval`, `new
Function`, or blob imports), so the browser is the only place artwork.ts can be
evaluated and validated. The reverse tool-RPC over the session WebSocket is
forced by the platform, not incidental.

## Target conversation protocol

**Anchor → user turns → edits tracked by hash → re-anchor only on drift →
recovery embedded in errors.** History is append-only, always, to preserve
prompt caching (Workers AI reports `cached_tokens` for gpt-oss).

### 1. Source anchoring

- The first message of every session embeds the full current artwork.ts (a few
  KB — it always fits) plus current parameter values.
- The model maintains its copy mentally through its own edits. No `read` tool.
- Static content (instructions + generated art API definition) stays in the
  system prompt, which never changes. All dynamic content (source, parameters)
  lives in messages. This maximizes the cacheable prefix.

### 2. Drift detection by hash

- The DO tracks `lastKnownHash`: the hash of the source as the model believes
  it to be. Set when an anchor message is written.
- Every `/api/prompt` request carries the current source (or its hash) from the
  frontend, which owns the source.
- On each prompt the DO compares hashes:
  - Match → append only the user message.
  - Mismatch → append one synthetic message first — "The user manually edited
    artwork.ts. Current contents: …full source… Current parameters: …" — then
    the user message. Never rewrite earlier history.
- This catches every drift source with no frontend notification choreography:
  manual code-panel edits, undo/redo via URL history navigation, bugs.

### 3. Tool responses carry the resulting hash (load-bearing)

The DO never sees the source; only the browser knows the bytes after an
operation. Every `edit`/`write` tool response must include the hash of the
resulting artwork.ts so the DO can update `lastKnownHash`.

Without this, the DO cannot account for the model's own edits, every
subsequent prompt looks like user drift, and the full source gets re-anchored
every turn — silently defeating the design. With validate-then-commit
(section 7), a rejected edit leaves the source unchanged, and only the
response hash tells the DO the truth either way.

### 4. Remove `read`; recovery lives in failure paths

- Drop the `read` tool. Reading happens through three channels: session-start
  anchor, hash-mismatch re-anchor, and failure responses.
- When an `edit` fails ("oldString not found", non-unique match) the tool error
  response automatically includes the current full source. Same for validation
  failures. Self-healing, bounded, costs tokens only when something went wrong.
- No search tool, no line/offset reads. Those earn their keep when the corpus
  does not fit in context; this file always fits. Revisit only if multi-file
  support ever lands.

### 5. `set_parameters` tool

Does not exist yet (current tools: read/edit/write). The frontend has unused
plumbing that fits: `applyPromptParameters` and `validatePromptParameter` in
`packages/frontend/app/workspace-controller.ts`.

- Tool input: `{ changes: { key: value, … } }`. Browser validates against the
  parameter definitions, applies, re-renders, responds ok or per-key errors.
- Anchor and re-anchor messages include current parameter values; definitions
  are already visible in the source itself.
- System prompt guidance: prefer `set_parameters` when a parameter covers the
  request ("make the ink red" is a knob-turn); edit code for structural
  changes; change `default:` values only when asked to change the artwork's
  baseline.
- The defaults-adoption behavior in the controller
  (`adoptChangedParameterDefaults`) stays as a safety net for when the model
  edits defaults directly.
- Open question: expose new-seed as a tool or a `set_parameters` special key
  ("give me a different variation" is a natural prompt).

### 6. Extract a pure agent loop

Pull the loop out of the `ArtworkSession` DO into a pure function, roughly
`runAgent({ model, history, executeTool, emit }) → outcome`. The DO keeps
storage, WebSockets, and RPC; the loop becomes testable in Bun and evaluable
against fixture executors. Prerequisite for the eval harness.

### 7. Validate-then-commit

Today an edit applies → commits to URL/state → validation reports failure →
model repairs. The user watches the artwork break and un-break. Instead: apply
to a shadow copy, evaluate in the browser worker, commit to visible state and
URL only on success; on failure respond with the validation error (plus current
source per section 4) without mutating visible state.

### 8. Async prompt + streaming

- `/api/prompt` currently runs the whole loop in one synchronous HTTP request.
  Change to: `202` immediately; loop runs inside the DO; results flow through
  the existing event WebSocket (which already replays). Enables prompt
  queueing and survives dropped requests.
- Stream text deltas as `conversation.text.delta` events; the frontend parser
  already models streaming parts. gpt-oss supports streaming.

## Eval harness

The domain is unusually eval-friendly: deterministic seeded rendering, small
sources, cheap scoring. Currently model choices are vibes-based.

- New workspace package (e.g. `packages/evals`), no heavy framework. A small
  bun-test-style runner over fixtures gets 90% of promptfoo/Braintrust;
  graduate later only if model-matrix dashboards are wanted.
- Fixture: `{ source, instruction, assertions }`. Runs the real (extracted)
  agent loop with a fixture executor instead of a browser.
- Headless validation: module loading + `validateScene` are pure TS except
  WebGL rendering — scene construction can run in Bun.
- Scores per case: validation passed, tool-error count, steps taken,
  tokens/cost, assertion results (regex/AST checks on output source, parameter
  checks).
- Use it to baseline gpt-oss vs llama, and to gate protocol changes (e.g.
  prove removing `read` doesn't regress).

## Implementation order

1. Anchor + hash protocol (sections 1–3): source travels with prompts, DO
   tracks `lastKnownHash`, tool responses report resulting hash, re-anchor on
   mismatch.
2. Remove `read`; embed current source in edit/validation failure responses
   (section 4).
3. Extract pure agent loop (section 6).
4. Eval harness with ~10 fixtures; baseline models (section: Eval harness).
5. `set_parameters` tool + system prompt guidance (section 5).
6. Validate-then-commit (section 7).
7. Async prompt + streaming deltas (section 8).

## Explicitly rejected

- Search tool / grep — corpus always fits in context.
- Ranged reads (line offsets) — same reason; wrong direction at this size.
- Frontend "user edited" notifications — hash comparison at prompt time is
  strictly more robust and needs no choreography.
- Rewriting history when the user edits — breaks prompt cache; append-only
  re-anchor messages instead.
- Server-side source of truth — workerd cannot evaluate artwork modules, and
  moving the source out of the URL would break the product's core sharing
  model.
