# Fieldnote Agent Guide

Fieldnote is a client-only React, Jotai, and Vite application.

## Commands

```sh
bun install
bun run dev
bun run build
bun run test
bun run typecheck
```

## React Constraints

- Never use Suspense.
- Never use `useEffect` or any effect hook.
- Never use React actions, async components, `use()`, transitions, or asynchronous React APIs.
- User work begins in ordinary event callbacks.
- Shared state uses Jotai atoms. Keep component-local transient state minimal.
- Imperative resources use callback refs with cleanup.
- Use `flushSync` when the DOM must commit before imperative work.

## Structure

- `app/FieldnoteApp.tsx` renders the product UI.
- `app/workspace-state.ts` owns shared Jotai atoms.
- `app/workspace-controller.ts` owns imperative browser resources and event operations.
- `app/runtime/` loads and validates inline artwork modules.
- `app/generative/` is the public artwork construction API.
- `app/assets/` contains browser integrations such as CodeMirror and WebGL.
