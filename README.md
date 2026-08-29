# FieldArt

FieldArt is a Bun monorepo containing a Vite frontend and a Cloudflare Worker backend.

## Structure

```text
packages/
    frontend/  React and Vite application
    worker/    Cloudflare Worker, Durable Objects, and Workers AI
    evals/     Agent eval harness (fixtures + headless runtime validation)
```

The frontend is a static page. The artwork source lives compressed in the URL. AI sessions run in a Durable Object per session, which calls Workers AI (optionally through an AI Gateway) and applies file changes in the browser over a WebSocket.

## Development

Install dependencies and build the frontend once so the Worker has static assets to serve:

```sh
bun install
bun run build
```

Start both the frontend and the Worker:

```sh
bun run dev
```

The frontend runs at `http://localhost:5176` and proxies `/api` to the Worker at `http://localhost:8787`.

## Evals

With `bun run dev` running (and `EVAL="true"` in `packages/worker/.dev.vars`):

```sh
bun run --cwd packages/evals eval           # all cases
bun run --cwd packages/evals eval color     # cases matching a substring
```

Each case runs the real agent loop against Workers AI with a headless executor
that validates edits using the actual frontend runtime.

## Deployment

```sh
bun run deploy
```

This builds the frontend and deploys the Worker with its static assets to Cloudflare. Details are documented in [`packages/worker/README.md`](./packages/worker/README.md).
