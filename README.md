# FieldArt

FieldArt is a Bun monorepo containing the Vite frontend and Cloudflare Worker backend.

## Structure

```text
packages/
    frontend/  React and Vite application
    backend/   Cloudflare Worker
```

## Development

Install dependencies from the repository root:

```sh
bun install
```

Start both the frontend and backend:

```sh
bun run dev
```

The frontend runs at `http://localhost:44100` and the backend runs at `http://localhost:8787`.

Backend setup, secrets, deployment, and validation details are documented in [`packages/backend/README.md`](./packages/backend/README.md).
