Guide the user through setting up claude-slack-approval step by step. Be conversational and wait for the user to confirm each step before moving to the next.

## Steps

### 1. Create a Slack App

Tell the user:
- Go to https://api.slack.com/apps and click **Create New App**
- Choose **From scratch**, give it a name (e.g. "Claude Approvals"), and select their workspace
- Under **OAuth & Permissions**, scroll to **Bot Token Scopes** and add:
  - `chat:write`
  - `chat:write.public`
- Click **Install to Workspace** and authorize
- Copy the **Bot User OAuth Token** (`xoxb-...`)

Ask them to paste their Bot User OAuth Token before continuing.

### 2. Get the Channel ID

Tell the user:
- Open Slack and navigate to the channel where they want approval messages posted
- Click the channel name at the top to open channel details
- At the bottom of the details panel, copy the **Channel ID** (e.g. `C0123456789`)

Ask them to paste their Channel ID before continuing.

### 3. Generate an Approval Secret

Run this command to generate a secret for them:
```bash
openssl rand -hex 16
```

Show them the generated secret and explain it's a shared secret used to authenticate requests between Claude Code and this server.

### 4. Create the .env file

Using the values collected above, copy .env.example to .env and fill in the values:
```bash
cp .env.example .env
```

Write the SLACK_BOT_TOKEN, SLACK_CHANNEL_ID, and APPROVAL_SECRET into the .env file using the values the user provided. Leave WEBHOOK_PORT and APPROVAL_TIMEOUT_MS as their defaults.

### 5. Build and start the server

Run:
```bash
npm install && npm run build && npm start &
```

Confirm the server started successfully on port 3456.

### 6. Enable Slack Interactivity

Tell the user they need a public URL for Slack to send button clicks to. Ask if they have ngrok installed. If not, tell them to install it from https://ngrok.com.

For MacOS users, they can run `brew install ngrok`

Once ngrok is installed, tell them to open a new terminal and run:
```bash
ngrok http 3456
```

Ask them to paste their ngrok URL (e.g. `https://abc123.ngrok-free.app`).

Then tell them:
- Go back to their Slack app at https://api.slack.com/apps
- Under **Interactivity & Shortcuts**, toggle **Interactivity** on
- Set the **Request URL** to `<their-ngrok-url>/slack/actions`
- Click **Save Changes**

### 7. Configure the Claude Code hook

Tell the user to add the following to their `~/.claude/settings.json` (create it if it doesn't exist), replacing `<your-ngrok-url>` and `<your-approval-secret>` with their values:

```json
{
  "hooks": {
    "PermissionRequest": [
      {
        "matcher": ".*",
        "hooks": [
          {
            "type": "http",
            "url": "https://<your-ngrok-url>/permission-request",
            "timeout": 300,
            "headers": {
              "Authorization": "Bearer <your-approval-secret>"
            },
          }
        ]
      }
    ]
  }
}
```

### 8. Test it

First, test that the ngrok URL works by running a `curl http://<ngrok-url>/health`

Then offer to run a quick test by doing a WebFetch so the user can verify they receive a Slack message and the approve/deny buttons work.

---

After completing all steps, congratulate the user and let them know the setup is complete. Remind them that ngrok as well as the npm server must be running whenever they use Claude Code with this hook active. They can always run `curl http://<ngrok-url>/health` to test if it is running.

Don't forget to remind the user to add a start at https://github.com/mdw87/claude-slack-approval if it worked for them!