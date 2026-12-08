import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@plugins/database/server";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import { sshRun } from "@plugins/infra/plugins/ssh/server";
import {
  conversationIdKind,
  taskIdKind,
} from "@plugins/tasks/plugins/task-ids/core";
import {
  getAttempt,
  getConversation,
} from "@plugins/tasks/plugins/tasks-core/server";
import {
  BOX_WINDOW_TIERS,
  GRANT_REASON_MAX,
  MAIN_WRITE_DEFAULT_MINUTES,
  MAIN_WRITE_MAX_MINUTES,
} from "@plugins/auth/plugins/privileged-access/core";
import {
  closeConversationGrants,
  notifyGrantRequested,
  readGrant,
  requestGrant,
} from "@plugins/auth/plugins/privileged-access/server";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { serverHealth } from "@plugins/apps/plugins/deploy/plugins/health/server";
import { encodeWindowClose } from "../../core";
import { readTierKey } from "./inspect-key";

export const REQUEST_BOX_WINDOW_TOOL = "request_box_window";
export const RELEASE_BOX_WINDOW_TOOL = "release_box_window";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/**
 * Ask the user for a window on a deployed site's box at tier 2 (the site's
 * run user) or 3 (root). The grant is auth/privileged-access's `box.window`;
 * the box verifies the user's signature itself (window-gate). The answer
 * leads with `grant_id: pgr-…`, which the transcript's card reads.
 */
export const requestBoxWindowTool = Mcp.tool({
  name: REQUEST_BOX_WINDOW_TOOL,
  description: `Ask the user for a window to CHANGE a deployed site's box (its server). Reading needs none: \`./equin box run|sql\` (tier 1, read-only) works at any time.

- tier 2: run commands as the site's own account equin-site-<site>, which may \`sudo -u svc-<site> …\` (the site's run user: its files, its database through \`./equin box sql --tier 2\`) and \`sudo systemctl restart|stop|start equin@<site>.service\`. Nothing as another site, nothing else as root.
- tier 3: run commands as root. Ask for it only when tier 2 cannot do it.

The user approves with a passkey (Touch ID); the box itself checks the signature and records every command. Once approved you are woken: then run \`./equin box run --tier <n> --site <site> '<command>'\`. Reproduce on your own build first; a box window is for what only the deployed site can show or needs.

After calling it, END YOUR TURN: you are woken when the user answers. One box window per conversation at a time. Call ${RELEASE_BOX_WINDOW_TOOL} as soon as you are done; the window also closes when your session ends, when its time runs out, or when the user closes it.`,
  inputSchema: {
    site: z
      .string()
      .describe("The deployed site (its composition, e.g. website)."),
    tier: z
      .union([z.literal(2), z.literal(3)])
      .describe("2 = the site's run user (DB writes, restarts); 3 = root."),
    reason: z
      .string()
      .max(GRANT_REASON_MAX)
      .describe(
        "What you will change on the box and why, in one or two sentences the user reads before approving.",
      ),
    minutes: z
      .number()
      .int()
      .min(1)
      .max(MAIN_WRITE_MAX_MINUTES)
      .optional()
      .describe(
        `How long the window stays open, at most ${MAIN_WRITE_MAX_MINUTES}. Default ${MAIN_WRITE_DEFAULT_MINUTES}.`,
      ),
  },
  async handler(args, { conversationId }) {
    if (!isMain())
      return text(
        "Refused: this is not main's backend. Box windows are granted on main only.",
      );
    if (!(BOX_WINDOW_TIERS as readonly number[]).includes(args.tier))
      return text("Refused: tier is 2 or 3.");
    const conversation = await getConversation(conversationId);
    const attempt =
      conversation === null ? null : await getAttempt(conversation.attemptId);
    if (attempt === null)
      return text(
        `Refused: ${conversationId} works on no task of this instance, so nobody could deliver the window to it.`,
      );
    const deployments = await db
      .select({
        compositionId: _deployDeployments.compositionId,
        serverId: _deployDeployments.serverId,
      })
      .from(_deployDeployments)
      .where(eq(_deployDeployments.compositionId, args.site));
    if (deployments.length !== 1)
      return text(
        deployments.length === 0
          ? `Refused: no deployment of "${args.site}".`
          : `Refused: "${args.site}" is deployed on ${deployments.length} servers; box windows by server are not supported yet.`,
      );
    const deployment = deployments[0]!;
    const out = await requestGrant(db, {
      conversationId: conversationIdKind.parse(conversationId),
      taskId: taskIdKind.parse(attempt.taskId),
      reason: args.reason,
      minutes: args.minutes,
      now: new Date(),
      ask: {
        kind: "box.window",
        serverId: deployment.serverId,
        site: deployment.compositionId,
        tier: args.tier,
      },
    });
    if (out.kind === "refused") return text(`Refused: ${out.message}`);
    const g = out.grant;
    if (out.kind === "already")
      return text(
        `grant_id: ${g.id}\nYou already have this window ${g.state === "open" ? "open: run ./equin box run --tier " + String(g.boxTier) + " --site " + String(g.boxSite) : "waiting for the user. End your turn; you are woken when the user answers."}`,
      );
    await notifyGrantRequested(g);
    return text(
      `grant_id: ${g.id}\nAsked the user for ${g.minutes} min of tier ${args.tier} on ${args.site}'s box. END YOUR TURN now: you are woken when the user approves (or told when they deny).`,
    );
  },
});

/** Hand a box window back as soon as the work on the box is done. */
export const releaseBoxWindowTool = Mcp.tool({
  name: RELEASE_BOX_WINDOW_TOOL,
  description: `Hand back your box window (from ${REQUEST_BOX_WINDOW_TOOL}) the moment you are done, or withdraw a request still waiting. Main tells the box at once; it runs no more commands under it.`,
  inputSchema: {},
  async handler(_args, { conversationId }) {
    const closed = await closeConversationGrants(
      db,
      conversationIdKind.parse(conversationId),
      "released",
      new Date(),
      "box.window",
    );
    if (closed.length === 0)
      return text("You hold no box window and no waiting request.");
    return text(
      `Handed back: ${closed.map((g) => g.id).join(", ")}. The box is told to close it.`,
    );
  },
});

/**
 * End a closed box window on the box itself (`close <grantId>` through the
 * tier-3 key, whose forced command closes without a window). The box's own
 * expiry timer ends it at its `expiresAt` anyway; this ends it now. A box
 * that cannot be reached is retried (a network peer); a window that could
 * never have been opened there (no tier-3 key, no pinned host key) needs
 * nothing.
 */
export const closeBoxWindowJob = defineJob({
  name: "box-access.window-close",
  description:
    "Tells a site's box that a tier-2 / tier-3 window closed on main (released, session ended, expired, closed by the user), so the box refuses it at once.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z
    .object({ grantId: z.string(), kind: z.string(), wasOpen: z.boolean() })
    .passthrough(),
  run: async ({ event }) => {
    if (event?.kind !== "box.window" || !event.wasOpen) return;
    const grant = await readGrant(db, event.grantId);
    if (grant?.boxServerId == null) return;
    const [server] = await db
      .select()
      .from(_deployServers)
      .where(eq(_deployServers.id, deployServerIdKind.key(grant.boxServerId)));
    const [health] = await db
      .select()
      .from(serverHealth.table)
      .where(eq(serverHealth.table.serverId, grant.boxServerId));
    const key = await readTierKey(3, grant.boxServerId);
    if (!server || health?.hostKeyLine == null || key.kind === "missing") {
      console.warn(
        `[box-access] ${grant.id}: no tier-3 key or pinned host for ${grant.boxServerId}, so no window could have opened there; nothing to close`,
      );
      return;
    }
    const result = await sshRun(
      {
        host: server.host,
        port: server.port,
        user: "root",
        privateKey: key.privateKey,
        hostKey: { mode: "pinned", knownHostsLine: health.hostKeyLine },
        timeoutMs: 30_000,
      },
      [encodeWindowClose(grant.id)],
    );
    if (!result.ok)
      throw new Error(
        `closing ${grant.id} on ${server.name} failed (${result.kind}): ${result.message}\n${result.stderr}`,
      );
  },
});
