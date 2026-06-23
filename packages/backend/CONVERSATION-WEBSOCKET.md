# OpenCode Event WebSocket

The WebSocket forwards native OpenCode SDK events. FieldArt-specific messages and conversation snapshots are not part of the protocol.

## Endpoint

```text
GET /api/opencode/session/:sessionID/events
```

Use `ws://` for local HTTP development and `wss://` in production.

## Authentication

In ChatGPT mode, the browser sends the existing `fieldart_session` cookie during the WebSocket handshake.

In Zen development mode, browsers cannot set the `x-fieldart-user` header on a WebSocket handshake. Pass the same stable development user ID used by the HTTP API:

```text
ws://localhost:8787/api/opencode/session/ses_.../events?user=<user-id>
```

## Events

Each WebSocket message is one OpenCode SDK event envelope:

```json
{
  "id": "evt_...",
  "type": "session.next.prompt.admitted",
  "properties": {
    "sessionID": "ses_...",
    "messageID": "msg_...",
    "prompt": { "text": "Hello" },
    "delivery": "steer",
    "timestamp": 0
  }
}
```

On connection, the server replays durable events for the session. It then forwards all live OpenCode events, including text and reasoning deltas. Consumers should deduplicate by event `id` when reconnecting.

The frontend derives its conversation state from these events. In particular, `session.next.prompt.admitted` makes a submitted user message visible immediately.

## Artwork Tool Transport

The same socket carries internal `fieldart.file.request` frames when an OpenCode `read`, `edit`, or `write` tool executes. The browser performs the operation against its authoritative `artwork.ts`, validates mutations, and responds with `fieldart.file.response`.

These transport frames are not OpenCode events. The corresponding model-visible lifecycle remains the native OpenCode tool event sequence (`session.next.tool.called`, `session.next.tool.success`, and `session.next.tool.failed`).

## Keepalive

Sending the exact text `ping` receives the exact text `pong`. The frontend may ignore `pong`.

## Related HTTP Endpoints

Create an empty session:

```text
POST /api/opencode/session
```

Send or continue a prompt:

```text
POST /api/opencode/prompt
Content-Type: application/json

{
  "sessionID": "ses_...",
  "text": "Hello"
}
```
