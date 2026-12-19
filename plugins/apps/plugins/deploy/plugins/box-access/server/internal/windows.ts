import { eq, or } from "drizzle-orm";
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
  formatReleaseGrantAnswer,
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
import { encodeWindowClose } from "../../core";
import { tier3Target } from "./tier3-target";

export const REQUEST_BOX_WINDOW_TOOL = "request_box_window";
export const RELEASE_BOX_WINDOW_TOOL = "release_box_window";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

/** What a window request resolved to: the server, and the site when it was asked by site. */
type WindowPlace =
  | { kind: "found"; serverId: string; serverName: string; site: string | null }
  | { kind: "refused"; message: string };

/**
 * Where a request's window is. By site: its one deployment's server. By
 * server (a name or an `srv-…` id from the servers registry): that server
 * itself, with no site — tier 3 only, since tier 2 is a site's run user. The
 * server's name is read from the registry here, never taken from the agent:
 * it is what the card the user signs under says.
 */
async function resolveWindowPlace(args: {
  site: string | undefined;
  server: string | undefined;
  tier: 2 | 3;
}): Promise<WindowPlace> {
  if ((args.site === undefined) === (args.server === undefined))
    return {
      kind: "refused",
      message:
        "name exactly one of site (a deployed site) and server (a machine in the servers registry).",
    };
  if (args.server !== undefined) {
    if (args.tier !== 3)
      return {
        kind: "refused",
        message: `tier ${args.tier} is a site's run user: name the site. A window asked by server is tier 3 (root).`,
      };
    const servers = await db
      .select({ id: _deployServers.id, name: _deployServers.name })
      .from(_deployServers)
      .where(
        or(
          eq(_deployServers.id, deployServerIdKind.key(args.server)),
          eq(_deployServers.name, args.server),
        ),
      );
    if (servers.length !== 1)
      return {
        kind: "refused",
        message:
          servers.length === 0
            ? `no server "${args.server}" in the servers registry. A machine with no site is registered by the user running \`./equin box enroll\`.`
            : `"${args.server}" matches ${servers.length} servers (${servers.map((s) => s.id).join(", ")}): pass the id.`,
      };
    const server = servers[0]!;
    return {
      kind: "found",
      serverId: server.id,
      serverName: server.name,
      site: null,
    };
  }
  const deployments = await db
    .select({
      compositionId: _deployDeployments.compositionId,
      serverId: _deployDeployments.serverId,
    })
    .from(_deployDeployments)
    .where(eq(_deployDeployments.compositionId, args.site ?? ""));
  if (deployments.length !== 1)
    return {
      kind: "refused",
      message:
        deployments.length === 0
          ? `no deployment of "${args.site}".`
          : `"${args.site}" is deployed on ${deployments.length} servers; box windows by site need it on one.`,
    };
  const deployment = deployments[0]!;
  const [server] = await db
    .select({ name: _deployServers.name })
    .from(_deployServers)
    .where(eq(_deployServers.id, deployServerIdKind.key(deployment.serverId)));
  if (server === undefined)
    return {
      kind: "refused",
      message: `"${args.site}" is deployed on ${deployment.serverId}, which is not in the servers registry.`,
    };
  return {
    kind: "found",
    serverId: deployment.serverId,
    serverName: server.name,
    site: deployment.compositionId,
  };
}

/**
 * Ask the user for a window on a box: a deployed site's, at tier 2 (the
 * site's run user) or 3 (root), or a server's own at tier 3 (a machine that
 * hosts no site). The grant is auth/privileged-access's `box.window`; the box
 * verifies the user's signature itself (window-gate). The answer leads with
 * `grant_id: pgr-…`, which the transcript's card reads.
 */
export const requestBoxWindowTool = Mcp.tool({
  name: REQUEST_BOX_WINDOW_TOOL,
  description: `Ask the user for a window to CHANGE a box: a deployed site's server (name the site), or a machine of the user's that hosts no site (name the server; tier 3 only). Reading needs none: \`./equin box run|sql\` (tier 1, read-only) works at any time.

- tier 2: run commands as the site's own account equin-site-<site>, which may \`sudo -u svc-<site> …\` (the site's run user: its files, its database through \`./equin box sql --tier 2\`) and \`sudo systemctl restart|stop|start equin@<site>.service\`. Nothing as another site, nothing else as root.
- tier 3: run commands as root. Ask for it only when tier 2 cannot do it.

The user approves with a passkey (Touch ID); the box itself checks the signature and records every command. Once approved you are woken: then run \`./equin box run --tier <n> --site <site> '<command>'\` (or \`--tier 3 --server <server>\` for a window asked by server: root, no TTY, 600 s per command). Reproduce on your own build first; a box window is for what only the deployed site can show or needs.

After calling it, END YOUR TURN: you are woken when the user answers. One box window per conversation at a time. Call ${RELEASE_BOX_WINDOW_TOOL} as soon as you are done; the window also closes when your session ends, when its time runs out, or when the user closes it.`,
  inputSchema: {
    site: z
      .string()
      .optional()
      .describe(
        "The deployed site (its composition, e.g. website). Exactly one of site and server.",
      ),
    server: z
      .string()
      .optional()
      .describe(
        "A machine in the servers registry that hosts no site, by name or srv-… id (tier 3 only). Exactly one of site and server.",
      ),
    tier: z
      .union([z.literal(2), z.literal(3)])
      .describe(
        "2 = the site's run user (DB writes, restarts; needs site); 3 = root.",
      ),
    // No .max here: requestGrant refuses a longer one in words that say how
    // to shorten it, which a schema error would not.
    reason: z
      .string()
      .describe(
        `What you will change on the box, as ONE short line (at most ${GRANT_REASON_MAX} characters) the user reads at a glance before approving, e.g. 'Install pending updates, switch SSH to key-only'. A headline, not a list of steps: the detail goes in your message.`,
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
    const place = await resolveWindowPlace({
      site: args.site,
      server: args.server,
      tier: args.tier,
    });
    if (place.kind === "refused") return text(`Refused: ${place.message}`);
    const where =
      place.site === null ? place.serverName : `${place.site}'s box`;
    const flag =
      place.site === null
        ? // The id: a registry name may hold a space or a quote.
          `--server ${place.serverId}`
        : `--site ${place.site}`;
    const out = await requestGrant(db, {
      conversationId: conversationIdKind.parse(conversationId),
      taskId: taskIdKind.parse(attempt.taskId),
      reason: args.reason,
      minutes: args.minutes,
      now: new Date(),
      ask: {
        kind: "box.window",
        serverId: place.serverId,
        serverName: place.serverName,
        site: place.site,
        tier: args.tier,
      },
    });
    if (out.kind === "refused") return text(`Refused: ${out.message}`);
    const g = out.grant;
    if (out.kind === "already")
      return text(
        `grant_id: ${g.id}\nYou already have this window ${g.state === "open" ? "open: run ./equin box run --tier " + String(g.boxTier) + " " + flag : "waiting for the user. End your turn; you are woken when the user answers."}`,
      );
    await notifyGrantRequested(g);
    return text(
      `grant_id: ${g.id}\nAsked the user for ${g.minutes} min of tier ${args.tier} on ${where}. END YOUR TURN now: you are woken when the user approves (or told when they deny).`,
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
    return text(
      formatReleaseGrantAnswer(
        "box.window",
        closed.map((g) => g.id),
      ),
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
    "Tells a box that a tier-2 / tier-3 window closed on main (released, session ended, expired, closed by the user), so the box refuses it at once.",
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
    const target = await tier3Target(grant.boxServerId);
    if (target.kind === "none") {
      console.warn(
        `[box-access] ${grant.id}: ${target.why} for ${grant.boxServerId}, so no window could have opened there; nothing to close`,
      );
      return;
    }
    const result = await sshRun(target.ssh, [encodeWindowClose(grant.id)]);
    if (!result.ok)
      throw new Error(
        `closing ${grant.id} on ${target.name} failed (${result.kind}): ${result.message}\n${result.stderr}`,
      );
  },
});
