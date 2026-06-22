# Fieldnote

A mathematical-art sketchbook for exploring fields, systems, and marks.

## Starter Shape

- `app/actions/controller.tsx` owns the top-level route actions.
- `app/routes.ts` defines the route contract.
- `app/router.ts` wires routes to handlers.
- `app/middleware/render.tsx` installs the request-scoped renderer used by actions.
- `app/ui/` holds the shared document shell and home page UI.
- `app/assets.ts` owns the server-side asset pipeline used by the asset route and renderer.
- `public/` contains static files served from the app root.

## Growing The App

- Put top-level route actions in `app/actions/controller.tsx`.
- Add `app/actions/<route-key>/controller.tsx` when a nested route map needs its own actions or middleware.
- Add directories like `app/data/` or `test/` when the app actually needs them.
- Move shared UI into `app/ui/` once more than one route needs it.

## Stack

- Bun
- React
- Jotai
- Vite
- WebGL2 scene renderer

WebGL2 renders backend-neutral point, rectangle, and path scenes. WebGPU can be added behind the same scene boundary when dense simulations justify it.

## Code-First Composition

Studies are complete JavaScript modules encoded directly in the page's `source` query parameter.
They import the public utilities in `@fieldnote/art`, default-export `defineArtwork()`, and produce
backend-neutral scenes rendered by shared WebGL2. The three examples in the selector are source
strings used only to construct their canonical URLs; there are no composition files or study registry.
See `app/generative/README.md` for the API and examples.



## Commands

```sh
bun install
bun run dev
bun test
bun run typecheck
```
