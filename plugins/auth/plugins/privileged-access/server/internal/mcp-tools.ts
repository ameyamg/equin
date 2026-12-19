import { z } from "zod";
import { db } from "@plugins/database/server";
import { MAIN_WRITE_GRANT_HEADER } from "@plugins/infra/plugins/endpoints/core";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import {
  conversationIdKind,
  taskIdKind,
} from "@plugins/tasks/plugins/task-ids/core";
import { recordNotification } from "@plugins/shell/plugins/notifications/server";
import { conversationRoute } from "@plugins/conversations/core";
import { agentManagerApp } from "@plugins/apps/plugins/agent-manager/plugins/shell/core";
import {
  getAttempt,
  getConversation,
} from "@plugins/tasks/plugins/tasks-core/server";
import {
  formatReleaseGrantAnswer,
  GRANT_REASON_MAX,
  PROVIDER_ID_RE,
  MAIN_WRITE_DEFAULT_MINUTES,
  MAIN_WRITE_MAX_MINUTES,
} from "../../core";
import { announceAccountWindows } from "./announce";
import {
  closeConversationGrants,
  grantSubject,
  requestGrant,
  type GrantRecord,
} from "./grants";

export const REQUEST_MAIN_WRITE_TOOL = "request_main_write";
export const RELEASE_MAIN_WRITE_TOOL = "release_main_write";
export const REQUEST_ACCOUNT_WRITE_TOOL = "request_account_write";
export const RELEASE_ACCOUNT_WRITE_TOOL = "release_account_write";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/** The attempt (and so the task and checkout) a conversation works on; null when it works on none. */
async function attemptOf(conversationId: string) {
  const conversation = await getConversation(conversationId);
  return conversation === null ? null : getAttempt(conversation.attemptId);
}

/**
 * The bell line for a new request: who asks for what, for how long, linking
 * to the conversation whose card answers it.
 */
export async function notifyGrantRequested(g: GrantRecord): Promise<void> {
  await recordNotification({
    type: "main-write-request",
    category: "confirmations",
    variant: "info",
    title: `An agent asks to ${grantSubject(g)}`,
    description: `For up to ${g.minutes} min: ${g.reason}`,
    linkTo: conversationRoute.link(agentManagerApp, {
      convId: g.conversationId,
    }),
    subjectId: g.conversationId,
    metadata: { grantId: g.id, conversationId: g.conversationId },
    dedupeKey: `main-write-request:${g.id}`,
  });
}

/**
 * Ask the user for a window of writes to main. The grant id leads the answer
 * (`grant_id: pgr-…`): the transcript's card reads it to draw the request
 * live, with Approve / Deny.
 */
export const requestMainWriteTool = Mcp.tool({
  name: REQUEST_MAIN_WRITE_TOOL,
  description: `Ask the user to let you change main (the user's own instance) for a while. Main only accepts changes from the user's browser: a write from your curl, a script or the agent browser is refused (or, until the user turns enforcement on, listed) unless you hold an open window.

Use it only when the change really must land on main — reproduce and test on your own build first (./equin url prints it). The user approves with Touch ID; once approved, you are woken with a token: send it as the \`${MAIN_WRITE_GRANT_HEADER}: <token>\` header on each write to main. Every write you make with it is listed to the user live.

After calling it, END YOUR TURN: you are woken when the user answers. One request per conversation at a time; asking while one waits or is open answers that one. Call ${RELEASE_MAIN_WRITE_TOOL} as soon as you are done. The window also closes when your session ends, when its time runs out, or when the user closes it.`,
  inputSchema: {
    // No .max here: requestGrant refuses a longer one in words that say how
    // to shorten it, which a schema error would not.
    reason: z
      .string()
      .describe(
        `What you will change on main, as ONE short line (at most ${GRANT_REASON_MAX} characters) the user reads at a glance before approving, e.g. 'Re-run the failed backup job to confirm the fix'. A headline, not a list of steps: the detail goes in your message.`,
      ),
    minutes: z
      .number()
      .int()
      .min(1)
      .max(MAIN_WRITE_MAX_MINUTES)
      .optional()
      .describe(
        `How long the window stays open, at most ${MAIN_WRITE_MAX_MINUTES}. Default ${MAIN_WRITE_DEFAULT_MINUTES}. Ask for what you need: you hand it back early anyway.`,
      ),
  },
  async handler(args, { conversationId }) {
    // Only main's gate reads a window: one opened on a worktree's backend
    // (an MCP pointed at it) would wait in a list the user never sees.
    if (!isMain())
      return text(
        "Refused: this is not main's backend. Main's gate is the only one that asks for a window; on your own build you may already write.",
      );
    const attempt = await attemptOf(conversationId);
    if (attempt === null)
      return text(
        `Refused: ${conversationId} works on no task of this instance, so nobody could deliver the window to it.`,
      );
    const out = await requestGrant(db, {
      conversationId: conversationIdKind.parse(conversationId),
      taskId: taskIdKind.parse(attempt.taskId),
      ask: { kind: "main.write" },
      reason: args.reason,
      minutes: args.minutes,
      now: new Date(),
    });
    if (out.kind === "refused") return text(`Refused: ${out.message}`);
    const g = out.grant;
    if (out.kind === "already")
      return text(
        `grant_id: ${g.id}\nYou already have a request that is ${g.state === "open" ? "open (use the token you were given)" : "waiting for the user"}. End your turn; you are woken when the user answers.`,
      );
    await notifyGrantRequested(g);
    return text(
      `grant_id: ${g.id}\nAsked the user for ${g.minutes} min of writes to main. END YOUR TURN now: you are woken with the token when the user approves (or told when they deny).`,
    );
  },
});

/** Hand a window back as soon as the work on main is done. */
export const releaseMainWriteTool = Mcp.tool({
  name: RELEASE_MAIN_WRITE_TOOL,
  description: `Hand back your window of writes to main (from ${REQUEST_MAIN_WRITE_TOOL}) the moment you are done, or withdraw a request still waiting. Its token stops working at once.`,
  inputSchema: {},
  async handler(_args, { conversationId }) {
    const closed = await closeConversationGrants(
      db,
      conversationIdKind.parse(conversationId),
      "released",
      new Date(),
      "main.write",
    );
    return text(
      formatReleaseGrantAnswer(
        "main.write",
        closed.map((g) => g.id),
      ),
    );
  },
});

/**
 * Ask the user for live writes to one of their real accounts from THIS
 * agent's checkout (D16 part B). The checkout is the conversation's own —
 * never a parameter — so a window reaches only the copy that asked.
 */
export const requestAccountWriteTool = Mcp.tool({
  name: REQUEST_ACCOUNT_WRITE_TOOL,
  description: `Ask the user to let YOUR worktree's app write to one of their real accounts (Gmail's Done all, Send, Label…) for a while. An agent worktree only reads the user's accounts: its writes are refused unless you hold an open window for that account.

Use it only when the bug shows on the real account alone — reproduce on test data first. These writes really change the user's account: say exactly what you will do. The user approves with Touch ID; your worktree's app then shows a banner, and every write it makes to that account is logged to the user. Nothing to send: while the window is open EVERY write your app makes to that account goes through — background jobs' too, not only the ones you trigger. Only OAuth accounts whose tokens expire (Google) can open one; each write gets a token narrowed to the scopes it asked for.

After calling it, END YOUR TURN: you are woken when the user answers. One request per conversation at a time; asking while one waits or is open answers that one. Call ${RELEASE_ACCOUNT_WRITE_TOOL} as soon as you are done. The window also closes when your session ends, when its time runs out, or when the user closes it.`,
  inputSchema: {
    provider: z
      .string()
      .regex(PROVIDER_ID_RE)
      .describe(
        'The account\'s provider id, as Settings → Accounts lists it: "google" for Gmail.',
      ),
    // No .max here: requestGrant refuses a longer one in words that say how
    // to shorten it, which a schema error would not.
    reason: z
      .string()
      .describe(
        `What your app will do to the real account, as ONE short line (at most ${GRANT_REASON_MAX} characters) the user reads at a glance before approving, e.g. 'Archive 3 Inbox threads to check Done all reaches Gmail'. A headline, not a list of steps: the detail goes in your message.`,
      ),
    minutes: z
      .number()
      .int()
      .min(1)
      .max(MAIN_WRITE_MAX_MINUTES)
      .optional()
      .describe(
        `How long the window stays open, at most ${MAIN_WRITE_MAX_MINUTES}. Default ${MAIN_WRITE_DEFAULT_MINUTES}. Ask for what you need: you hand it back early anyway.`,
      ),
  },
  async handler(args, { conversationId }) {
    // Main holds the windows central asks about.
    if (!isMain())
      return text(
        "Refused: this is not main's backend. Account windows are main's records; ask through main's MCP.",
      );
    const attempt = await attemptOf(conversationId);
    if (attempt === null)
      return text(
        `Refused: ${conversationId} works on no task of this instance, so it has no checkout a window could open for.`,
      );
    // A worktree lives at <root>/<attemptId> (conversations/workspace's
    // pathFor): its checkout IS the attempt id.
    const checkout = attempt.id;
    const out = await requestGrant(db, {
      conversationId: conversationIdKind.parse(conversationId),
      taskId: taskIdKind.parse(attempt.taskId),
      ask: { kind: "account.write", checkout, providerId: args.provider },
      reason: args.reason,
      minutes: args.minutes,
      now: new Date(),
    });
    if (out.kind === "refused") return text(`Refused: ${out.message}`);
    const g = out.grant;
    if (out.kind === "already")
      return text(
        `grant_id: ${g.id}\nYou already have a live-write request (${args.provider} from ${checkout}) that is ${g.state === "open" ? "open: your app's writes go through" : "waiting for the user"}. Release it with ${RELEASE_ACCOUNT_WRITE_TOOL} to ask for another; otherwise end your turn.`,
      );
    await notifyGrantRequested(g);
    return text(
      `grant_id: ${g.id}\nAsked the user for ${g.minutes} min of live writes to their ${args.provider} account from ${checkout}. END YOUR TURN now: you are woken when the user approves or denies.`,
    );
  },
});

/** Hand an account window back as soon as the test is done. */
export const releaseAccountWriteTool = Mcp.tool({
  name: RELEASE_ACCOUNT_WRITE_TOOL,
  description: `Hand back your window of live account writes (from ${REQUEST_ACCOUNT_WRITE_TOOL}) the moment you are done, or withdraw a request still waiting. Your worktree's writes to the account are refused again at once.`,
  inputSchema: {},
  async handler(_args, { conversationId }) {
    const closed = await closeConversationGrants(
      db,
      conversationIdKind.parse(conversationId),
      "released",
      new Date(),
      "account.write",
    );
    if (closed.length > 0) announceAccountWindows(closed);
    return text(
      formatReleaseGrantAnswer(
        "account.write",
        closed.map((g) => g.id),
      ),
    );
  },
});
