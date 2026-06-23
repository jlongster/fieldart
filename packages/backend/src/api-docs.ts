import { inferenceConfig } from "./inference-config"

export const apiDocs = () => `# FieldArt HTTP API

Base URL: the origin serving this document.

Current inference method: \`${inferenceConfig.method}\`

Current model: \`${inferenceConfig.method === "zen" ? inferenceConfig.zen.model : inferenceConfig.chatgpt.model}\`

## Authentication

### Zen mode

Send a stable development user ID:

\`\`\`http
x-fieldart-user: <user-id>
\`\`\`

### ChatGPT mode

Send the signed FieldArt session returned by OAuth:

\`\`\`http
Authorization: Bearer <fieldart-session>
\`\`\`

## Create A Session

\`POST /api/opencode/session\`

Creates an empty OpenCode session without sending a prompt.

Success response, HTTP \`201\`:

\`\`\`json
{
  "sessionID": "ses_..."
}
\`\`\`

Use the returned \`sessionID\` with \`POST /api/opencode/prompt\`.

## Send A Prompt

\`POST /api/opencode/prompt\`

Create a new session by omitting \`sessionID\`:

\`\`\`json
{
  "text": "Start a new conversation"
}
\`\`\`

Continue an existing session:

\`\`\`json
{
  "sessionID": "ses_...",
  "text": "Make it blue"
}
\`\`\`

\`text\` becomes the OpenCode user message. FieldArt system instructions and the artwork API contract are owned by the backend.

### Success Response

HTTP \`200\`:

\`\`\`json
{
  "sessionID": "ses_...",
  "eventTypes": [
    "session.next.prompt.promoted",
    "session.next.step.started",
    "session.next.text.started",
    "session.next.text.ended",
    "session.next.step.ended"
  ],
  "messages": [
    {
      "id": "msg_...",
      "type": "user",
      "text": "Start a new conversation",
      "time": { "created": "2026-06-16T23:37:08.330Z" }
    },
    {
      "id": "msg_...",
      "type": "assistant",
      "agent": "build",
      "model": {
        "id": "north-mini-code-free",
        "providerID": "opencode"
      },
      "content": [
        { "type": "reasoning", "id": "reasoning-0", "text": "..." },
        { "type": "text", "id": "text-0", "text": "Hello!" }
      ],
      "finish": "stop",
      "cost": 0,
      "tokens": {
        "input": 7,
        "output": 2,
        "reasoning": 39,
        "cache": { "read": 0, "write": 0 }
      },
      "time": {
        "created": "2026-06-16T23:37:09.143Z",
        "completed": "2026-06-16T23:37:09.400Z"
      }
    }
  ]
}
\`\`\`

\`sessionID\` identifies the conversation. Reuse it for follow-up prompts. The \`messages\` array contains the complete projected session history, ordered oldest to newest.

Assistant \`content\` may contain \`text\`, \`reasoning\`, or tool-related parts.

## Stream OpenCode Events

\`GET /api/opencode/session/:sessionID/events\`

Upgrade this request to a WebSocket. The server replays durable events and then forwards all live events using the native OpenCode SDK envelope:

\`\`\`json
{
  "id": "evt_...",
  "type": "session.next.prompt.admitted",
  "properties": {
    "sessionID": "ses_...",
    "messageID": "msg_...",
    "prompt": { "text": "Hello" }
  }
}
\`\`\`

The stream includes live text and reasoning deltas. Derive conversation state from the events and deduplicate replayed events by \`id\`. Sending the text \`ping\` receives \`pong\`.

The socket must remain connected while a prompt runs. Native OpenCode \`read\`, \`edit\`, and \`write\` calls are executed by the browser against its authoritative \`artwork.ts\` source and represented to clients through the normal OpenCode tool events.

Browser WebSockets use the FieldArt session cookie in ChatGPT mode. In Zen development mode, where browsers cannot set \`x-fieldart-user\` during a WebSocket handshake, pass the same stable ID as \`?user=<user-id>\`.

## Abort A Session

\`POST /api/opencode/session/:sessionID/abort\`

Success response, HTTP \`202\`:

\`\`\`json
{
  "aborted": true,
  "sessionID": "ses_..."
}
\`\`\`

Aborting an idle session is a successful no-op.

## Configuration

\`GET /api/config\`

\`\`\`json
{
  "inference": "zen",
  "model": "north-mini-code-free",
  "requiresAuthentication": false
}
\`\`\`

## Health

\`GET /health\`

\`\`\`json
{ "ok": true }
\`\`\`

## Errors

- HTTP \`400\`, plain text: \`Invalid text\` or \`Invalid sessionID\`.
- HTTP \`401\`, plain text: missing user identity or authentication.
- HTTP \`502\`, JSON provider/OpenCode failure:

\`\`\`json
{
  "error": {
    "message": "Provider request failed",
    "kind": "RateLimit",
    "status": 429,
    "body": "...",
    "requestId": "..."
  }
}
\`\`\`
`
