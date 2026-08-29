# FieldArt Backend

FieldArt runs as one native Bun service. It serves the API, production frontend, and conversation WebSockets. Each user has a persistent SQLite database under `FIELDART_DATA_DIR/users`; active OpenCode runtimes and sockets live in the Bun process.

## Local Setup

Requirements: Bun and Git.

```sh
bun install
bun run setup:opencode
cp packages/backend/.dev.vars.example packages/backend/.env
```

Generate and place a stable secret of at least 32 characters in `.env`:

```sh
openssl rand -base64 32
```

Start the Vite frontend and Bun backend:

```sh
bun run dev
```

The frontend is at `http://localhost:5176`. Vite proxies `/api`, `/health`, and WebSockets to the backend at `http://localhost:8787`.

## Configuration

```env
FIELDART_SECRET=<stable-random-secret>
FIELDART_INFERENCE=zen
FIELDART_ZEN_MODEL=north-mini-code-free
FIELDART_CHATGPT_MODEL=gpt-5.5
FIELDART_DATA_DIR=./data
FIELDART_BACKUP_DIR=./data/backups
FIELDART_BACKUP_RETENTION=28
FIELDART_RUNTIME_IDLE_MS=900000
PORT=8787
HOST=0.0.0.0
```

Set `FIELDART_INFERENCE=chatgpt` to require ChatGPT device authentication. Changing `FIELDART_SECRET` invalidates sessions and makes existing encrypted OAuth credentials unreadable.

## Validation

```sh
bun run typecheck
bun run test
bun run build
```

## Persistence And Restarts

OpenCode sessions, events, and encrypted credentials persist in SQLite. A process or VM restart disconnects WebSockets and interrupts active prompts, but the frontend reconnects automatically and replays stored events. In-progress OAuth device attempts must be restarted.

Cloudflare Durable Object state is not imported automatically. This deployment starts with native SQLite databases; migrate any valuable Worker-era state before switching traffic.

Create an online SQLite backup with:

```sh
bun run --cwd packages/backend backup
```

The supplied systemd timer runs this every six hours and retains 28 snapshots by default. `FIELDART_BACKUP_DIR` should point to storage that is copied off the VM; the persistent exe.dev disk is not itself a backup.

## exe.dev Deployment

On a fresh VM, create a dedicated user and install the application at `/opt/fieldart`:

```sh
sudo useradd --create-home --shell /bin/bash fieldart
sudo mkdir -p /opt/fieldart /var/lib/fieldart /var/backups/fieldart
sudo chown -R fieldart:fieldart /opt/fieldart /var/lib/fieldart /var/backups/fieldart
sudo -u fieldart bash -lc 'curl -fsSL https://bun.sh/install | bash'
sudo -u fieldart git clone <repository-url> /opt/fieldart
sudo -u fieldart bash -lc 'cd /opt/fieldart && ~/.bun/bin/bun install --frozen-lockfile && ~/.bun/bin/bun run setup:opencode && ~/.bun/bin/bun run build'
```

Create `/etc/fieldart.env`:

```env
FIELDART_SECRET=<stable-random-secret>
FIELDART_INFERENCE=zen
FIELDART_DATA_DIR=/var/lib/fieldart
FIELDART_BACKUP_DIR=/var/backups/fieldart
FIELDART_BACKUP_RETENTION=28
PORT=8787
HOST=0.0.0.0
```

Install and start the supplied units:

```sh
sudo cp deploy/fieldart.service deploy/fieldart-backup.service deploy/fieldart-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fieldart.service fieldart-backup.timer
curl http://localhost:8787/health
```

Configure the exe.dev proxy from your local machine:

```sh
ssh exe.dev share port <vm-name> 8787
ssh exe.dev share set-public <vm-name>
```

exe.dev terminates TLS and supports the WebSocket upgrade, so no nginx or Caddy layer is required.

## OpenCode Dependency

`bun run setup:opencode` fetches a pinned OpenCode revision into `packages/backend/.opencode`, installs its dependencies, and links the three unpublished packages used by FieldArt. Set `OPENCODE_ROOT` to use an existing checkout instead.
