# claude-slack-approval

A lightweight server that routes [Claude Code](https://docs.anthropic.com/en/docs/claude-code) permission requests to Slack for human approval. When Claude Code wants to run a tool that requires permission, this server posts an interactive message to a Slack channel with Approve/Deny buttons and relays the decision back.

![Permission request flow](https://img.shields.io/badge/Claude_Code-Hook-blue)

## How it works

1. Claude Code fires a `PermissionRequest` hook that sends a POST to this server.
2. The server posts an interactive message to a configured Slack channel.
3. A human clicks **Approve** or **Deny** in Slack.
4. The server responds to Claude Code with the decision.
5. If no one responds within the timeout (default 5 minutes), the request is auto-denied.

## Prerequisites

- **Node.js** 18+
- A **Slack App** with:
  - A Bot Token (`xoxb-...`) with `chat:write` permissions
  - **Interactivity** enabled, with the Request URL pointed at `<your-server>/slack/actions`

## Setup

### 1. Clone and install

```bash
git clone https://github.com/yourusername/claude-slack-approval.git
cd claude-slack-approval
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your values:

| Variable | Description | Default |
|---|---|---|
| `SLACK_BOT_TOKEN` | Slack Bot User OAuth Token (`xoxb-...`) | *required* |
| `SLACK_CHANNEL_ID` | Channel ID to post approval requests to | *required* |
| `APPROVAL_SECRET` | Shared secret for authenticating hook requests | *required* |
| `WEBHOOK_PORT` | Port the server listens on | `3456` |
| `APPROVAL_TIMEOUT_MS` | Auto-deny timeout in milliseconds | `300000` (5 min) |

### 3. Build and start

```bash
npm run build
npm start
```

### 4. Configure Claude Code hook

Add this to your Claude Code [hooks configuration](https://docs.anthropic.com/en/docs/claude-code/hooks) (`.claude/settings.json` or `~/.claude/settings.json`):

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "type": "http",
        "url": "http://localhost:3456/permission-request",
        "headers": {
          "Authorization": "Bearer <your-approval-secret>"
        }
      }
    ]
  }
}
```

### 5. Expose to Slack (for interactivity)

Slack needs to reach your `/slack/actions` endpoint. For local development, use a tunnel like [ngrok](https://ngrok.com/):

```bash
ngrok http 3456
```

Then set your Slack app's **Interactivity Request URL** to `https://<your-ngrok-url>/slack/actions`.

## API

### `POST /permission-request`

Called by Claude Code's `PermissionRequest` hook.

**Headers:** `Authorization: Bearer <APPROVAL_SECRET>`

**Body:**
```json
{
  "tool_name": "Bash",
  "tool_input": { "command": "rm -rf /tmp/old-cache" }
}
```

**Response:**
```json
{
  "hookSpecificOutput": {
    "hookEventName": "PermissionRequest",
    "decision": { "behavior": "allow" }
  }
}
```

### `POST /slack/actions`

Slack interactivity webhook endpoint. Receives button click payloads from Slack.

### `GET /health`

Returns `{ "status": "ok" }`.

## Development

```bash
npm run dev    # watch mode — recompiles on changes
npm run build  # one-time build
npm start      # run the compiled server
```

## License

MIT
