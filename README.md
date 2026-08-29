# FieldArt

FieldArt is a Bun monorepo containing a Vite frontend and a native Bun backend for exe.dev.

## Structure

```text
packages/
    frontend/  React and Vite application
    backend/   Bun HTTP, WebSocket, and SQLite service
```

## Development

Install dependencies from the repository root:

```sh
bun install
bun run setup:opencode
```

Start both the frontend and backend:

```sh
bun run dev
```

The frontend runs at `http://localhost:5176` and the backend runs at `http://localhost:8787`.

Backend setup, secrets, deployment, and validation details are documented in [`packages/backend/README.md`](./packages/backend/README.md).
