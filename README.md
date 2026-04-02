# claude-slack-approval

A lightweight server that routes [Claude Code](https://docs.anthropic.com/en/docs/claude-code) permission requests to Slack for human approval. When Claude Code wants to run a tool that requires permission, this server posts an interactive message to a Slack channel with Approve/Deny buttons and relays the decision back.

![Permission request flow](https://img.shields.io/badge/Claude_Code-Hook-blue)

## How it works

1. You start a simple node.js server by running `npm start` in this repo, and use ngrok to make it available to Slack
2. Claude Code fires a `PermissionRequest` hook that sends a POST to this server.
3. The server posts an interactive message to a configured Slack channel.
4. A human clicks **Approve** or **Deny** in Slack.
5. The server responds to Claude Code with the decision.
6. If no one responds within the timeout (default 5 minutes), the request is auto-denied.

## Quick Setup

First clone the repo and start Claude Code from inside the repo root:
```bash
git clone https://github.com/mdw87/claude-slack-approval.git
cd claude-slack-approval && claude
```

Then once in a Claude Code session, run `/setup-slack-auth-bot` — Claude will walk you through the entire setup interactively.

---

## Manual Setup

### Prerequisites

- **Node.js** 18+
- A **Slack App** (setup instructions below)

## Setup

### 1. Create a Slack App

1. Go to [api.slack.com/apps](https://api.slack.com/apps) and click **Create New App**.
2. Choose **From scratch**, give it a name (e.g. "Claude Approvals"), and select your workspace.
3. Under **OAuth & Permissions**, scroll to **Bot Token Scopes** and add:
   - `chat:write` — to post approval messages
   - `chat:write.public` — to post to channels without being invited
4. Click **Install to Workspace** at the top of the OAuth & Permissions page and authorize the app.
5. Copy the **Bot User OAuth Token** (`xoxb-...`) — this is your `SLACK_BOT_TOKEN`.

### 2. Get the Slack Channel ID

1. Open Slack and navigate to the channel where you want approval messages posted.
2. Click the channel name at the top to open channel details.
3. At the bottom of the details panel, you'll see the **Channel ID** (e.g. `C0123456789`) — copy it. This is your `SLACK_CHANNEL_ID`.

### 3. Clone and install

```bash
git clone https://github.com/mdw87/claude-slack-approval.git
cd claude-slack-approval
npm install
```

### 4. Configure environment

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

Pick any string for `APPROVAL_SECRET` — it just needs to match between your `.env` and your Claude Code hook config. You can generate one with:

```bash
openssl rand -hex 16
```

### 5. Build and start

```bash
npm run build
npm start
```

### 6. Enable Slack Interactivity

Slack needs to reach your `/slack/actions` endpoint to deliver button clicks.

1. If running locally, start a tunnel like [ngrok](https://ngrok.com/):
   ```bash
   ngrok http 3456
   ```
2. Go back to your Slack app at [api.slack.com/apps](https://api.slack.com/apps).
3. Under **Interactivity & Shortcuts**, toggle **Interactivity** on.
4. Set the **Request URL** to `https://<your-ngrok-url>/slack/actions` (or your production URL).
5. Click **Save Changes**.

### 7. Configure Claude Code hook

Add this to your Claude Code [hooks configuration](https://docs.anthropic.com/en/docs/claude-code/hooks) (`.claude/settings.json` or `~/.claude/settings.json`):

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "type": "http",
        "url": "http://<your-ngrok-url>/permission-request",
        "headers": {
          "Authorization": "Bearer <your-approval-secret>"
        }
      }
    ]
  }
}
```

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
