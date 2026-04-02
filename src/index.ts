import "dotenv/config";
import { WebClient, type Block, type KnownBlock } from "@slack/web-api";
import express from "express";
import { randomBytes } from "crypto";

// ─── Config ──────────────────────────────────────────────────────────────────

const SLACK_BOT_TOKEN = process.env.SLACK_BOT_TOKEN;
const SLACK_CHANNEL = process.env.SLACK_CHANNEL_ID;
const WEBHOOK_PORT = parseInt(process.env.WEBHOOK_PORT ?? "3456");
const APPROVAL_TIMEOUT_MS = parseInt(
  process.env.APPROVAL_TIMEOUT_MS ?? String(5 * 60 * 1000)
);
const APPROVAL_SECRET = process.env.APPROVAL_SECRET;

if (!SLACK_BOT_TOKEN || !SLACK_CHANNEL) {
  console.error("ERROR: SLACK_BOT_TOKEN and SLACK_CHANNEL_ID must be set");
  process.exit(1);
}

if (!APPROVAL_SECRET) {
  console.error("ERROR: APPROVAL_SECRET must be set");
  process.exit(1);
}

const slack = new WebClient(SLACK_BOT_TOKEN);

// ─── Pending approval store ───────────────────────────────────────────────────

interface PendingApproval {
  resolve: (approved: boolean) => void;
  req: express.Request;
  channelId: string;
  messageTs: string;
  timeout: NodeJS.Timeout;
}

const pending = new Map<string, PendingApproval>();

// Keeps channel/ts for requests that have already been resolved, so stale
// Slack button clicks can still update the message.
const resolved = new Map<string, { channelId: string; messageTs: string }>();

// ─── Express server ──────────────────────────────────────────────────────────

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ─── Auth middleware ─────────────────────────────────────────────────────────

function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const auth = req.headers.authorization;
  if (auth !== `Bearer ${APPROVAL_SECRET}`) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatInput(input: unknown): string {
  const str = JSON.stringify(input, null, 2);
  return str.length > 2800 ? str.slice(0, 2800) + "\n…(truncated)" : str;
}

async function requestApproval(
  requestId: string,
  req: express.Request,
  toolName: string,
  input: unknown
): Promise<boolean> {
  const inputText = formatInput(input);

  const blocks: (Block | KnownBlock)[] = [
    {
      type: "header",
      text: { type: "plain_text", text: "🔐 Permission Request" },
    },
    {
      type: "section",
      fields: [
        { type: "mrkdwn", text: `*Tool:*\n\`${toolName}\`` },
        { type: "mrkdwn", text: `*Request ID:*\n\`${requestId}\`` },
      ],
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `*Input:*\n\`\`\`${inputText}\`\`\``,
      },
    },
    {
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "✅ Approve" },
          style: "primary",
          value: `approve:${requestId}`,
          action_id: `approve_${requestId}`,
        },
        {
          type: "button",
          text: { type: "plain_text", text: "❌ Deny" },
          style: "danger",
          value: `deny:${requestId}`,
          action_id: `deny_${requestId}`,
        },
      ],
    },
    {
      type: "context",
      elements: [
        {
          type: "mrkdwn",
          text: `⏱️ Auto-denied in ${Math.round(APPROVAL_TIMEOUT_MS / 60000)} minutes if no response`,
        },
      ],
    },
  ];

  const result = await slack.chat.postMessage({
    channel: SLACK_CHANNEL!,
    text: `Permission request: \`${toolName}\``,
    blocks,
  });

  if (!result.ok || !result.ts || !result.channel) {
    throw new Error(`Slack post failed: ${result.error}`);
  }

  const channelId = result.channel;
  const messageTs = result.ts;

  const approved = await new Promise<boolean>((resolve) => {
    const timeout = setTimeout(() => {
      pending.delete(requestId);
      resolved.set(requestId, { channelId, messageTs });
      resolve(false);

      slack.chat
        .update({
          channel: channelId,
          ts: messageTs,
          text: "⏱️ Request timed out — auto-denied",
          blocks: [
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: "⏱️ *Timed out* — auto-denied",
              },
            },
          ],
        })
        .catch((err: unknown) =>
          console.error(`Failed to update timed-out message: ${err}`)
        );
    }, APPROVAL_TIMEOUT_MS);

    pending.set(requestId, { resolve, req, channelId, messageTs, timeout });
  });

  resolved.set(requestId, { channelId, messageTs });
  return approved;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// Claude Code PermissionRequest hook endpoint
app.post("/permission-request", requireAuth, async (req, res) => {
  const { tool_name, tool_input } = req.body;

  if (!tool_name) {
    res.status(400).json({ error: "Missing tool_name" });
    return;
  }

  console.log(`[slack-approval] Permission request for: ${tool_name}`);

  const requestId = randomBytes(4).toString("hex");

  // If Claude Code approves/denies via the CLI, it closes the connection before
  // we can respond. Detect that and update the Slack message accordingly.
  req.on("close", () => {
    if (res.headersSent) return;
    const entry = pending.get(requestId);
    if (!entry) return;

    clearTimeout(entry.timeout);
    pending.delete(requestId);
    resolved.set(requestId, {
      channelId: entry.channelId,
      messageTs: entry.messageTs,
    });
    entry.resolve(false);

    slack.chat
      .update({
        channel: entry.channelId,
        ts: entry.messageTs,
        text: "💻 Approved via CLI",
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "💻 *Approved via CLI*" },
          },
        ],
      })
      .catch((err: unknown) =>
        console.error(`Failed to update CLI-approved message: ${err}`)
      );
  });

  try {
    const approved = await requestApproval(requestId, req, tool_name, tool_input);

    console.log(
      `[slack-approval] Decision for ${tool_name}: ${approved ? "APPROVED" : "DENIED"}`
    );

    res.json({
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: approved
          ? { behavior: "allow" }
          : { behavior: "deny", message: "Denied via Slack" },
      },
    });
  } catch (err) {
    console.error(`[slack-approval] Error: ${err}`);
    res.status(500).json({ error: "Failed to request approval" });
  }
});

// Slack interactive webhook (button clicks)
app.post("/slack/actions", (req, res) => {
  res.sendStatus(200);

  let payload: Record<string, any>;
  try {
    payload = JSON.parse(req.body.payload ?? req.body);
  } catch {
    console.error("Failed to parse Slack action payload");
    return;
  }

  if (payload.type !== "block_actions") return;

  const action = payload.actions?.[0];
  if (!action?.value) return;

  const [decision, requestId] = (action.value as string).split(":");
  const entry = pending.get(requestId);

  // Request already resolved (e.g. timed out)
  if (!entry) {
    const prior = resolved.get(requestId);
    if (!prior) return;
    slack.chat
      .update({
        channel: prior.channelId,
        ts: prior.messageTs,
        text: "⚠️ Already resolved",
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: "⚠️ *Already resolved* — this request was handled via CLI or timed out",
            },
          },
        ],
      })
      .catch((err: unknown) =>
        console.error(`Failed to update already-resolved message: ${err}`)
      );
    return;
  }

  clearTimeout(entry.timeout);
  pending.delete(requestId);

  // If Claude Code's connection is already gone, the user approved via CLI
  if (entry.req.destroyed) {
    resolved.set(requestId, {
      channelId: entry.channelId,
      messageTs: entry.messageTs,
    });
    entry.resolve(true);

    slack.chat
      .update({
        channel: entry.channelId,
        ts: entry.messageTs,
        text: "💻 Already approved via CLI",
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "💻 *Already approved via CLI*" },
          },
        ],
      })
      .catch((err: unknown) =>
        console.error(`Failed to update CLI-approved message: ${err}`)
      );
    return;
  }

  const approved = decision === "approve";
  const userName: string = payload.user?.name ?? "someone";
  const statusText = approved
    ? `✅ *Approved* by @${userName}`
    : `❌ *Denied* by @${userName}`;

  slack.chat
    .update({
      channel: entry.channelId,
      ts: entry.messageTs,
      text: approved
        ? `✅ Approved by @${userName}`
        : `❌ Denied by @${userName}`,
      blocks: [
        {
          type: "section",
          text: { type: "mrkdwn", text: statusText },
        },
      ],
    })
    .catch((err: unknown) =>
      console.error(`Failed to update message: ${err}`)
    );

  entry.resolve(approved);
});

// Health check
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

// ─── Start ───────────────────────────────────────────────────────────────────

app.listen(WEBHOOK_PORT, () => {
  console.log(`Slack approval server running on port ${WEBHOOK_PORT}`);
});
