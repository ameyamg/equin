/**
 * One inspect session: resolve the site to its server and the server's inspect
 * key, send the command, hand back what it printed and its exit code.
 *
 * Everything resolves against MAIN's namespace, whatever checkout runs this:
 * the deployments and servers registry is main's (a worktree's DB is a fork
 * of it), and the inspect key is machine-scoped, so an unbuilt worktree can
 * investigate as well as main can.
 */
import { writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  MAIN_WORKTREE_NAME,
  namespaceUrl,
} from "@plugins/infra/plugins/namespace/core";
import { gatewayPortSync } from "@plugins/infra/plugins/launcher/plugins/gateway-port/data-dirs";
import { readEnv } from "@plugins/infra/plugins/launcher/plugins/env-names/core";
import { openShortLivedClient } from "@plugins/database/plugins/admin/server";
import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { EndpointError } from "@plugins/infra/plugins/endpoints/core";
import { provideHostServicesUnbooted } from "@plugins/framework/plugins/server-core/core";
import { SecretStore } from "@plugins/infra/plugins/secrets/server";
import { centralSecretStoreFor } from "@plugins/infra/plugins/secrets/machine";
import { checkoutNamespace } from "@plugins/infra/plugins/paths/core";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { sshRun } from "@plugins/infra/plugins/ssh/server";
import {
  listDeployments,
  type Deployment,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { serverHealth } from "@plugins/apps/plugins/deploy/plugins/health/server";
import {
  INSPECT_ACCOUNT,
  INSPECT_EXIT_TRAILER,
  INSPECT_LIMITS,
  NO_WINDOW,
  siteAccount,
  WINDOW_EXIT_TRAILER,
  WINDOW_LIMITS,
  encodeInspectRequest,
  encodeWindowRequest,
  splitInspectStderr,
  type WindowAuth,
} from "@plugins/apps/plugins/deploy/plugins/box-access/core";
import {
  readTierKey,
  type BoxTier,
} from "@plugins/apps/plugins/deploy/plugins/box-access/server";
import { readBoxWindow } from "@plugins/auth/plugins/privileged-access/server";

/** A refusal: the reason, printed, and a non-zero exit. */
export class BoxRefusal extends Error {}

/** The deployment `--site` names, or the only one with a hostname. */
async function resolveSite(site: string | undefined): Promise<Deployment> {
  const origin = namespaceUrl(MAIN_WORKTREE_NAME, "", gatewayPortSync());
  let deployments: Deployment[];
  try {
    deployments = await callEndpoint(listDeployments, {}, { origin });
  } catch (err) {
    if (err instanceof TypeError) {
      throw new BoxRefusal(
        `cannot reach main's backend at ${origin} to read the deployments: is equin running?`,
      );
    }
    if (err instanceof EndpointError) throw new BoxRefusal(err.message);
    throw err;
  }
  const candidates =
    site === undefined
      ? deployments.filter((d) => d.hostnames.length > 0)
      : deployments.filter((d) => d.compositionId === site);
  const listing = deployments
    .map(
      (d) => `${d.compositionId} (${d.hostnames.join(", ") || "no hostname"})`,
    )
    .join(", ");
  if (candidates.length === 1) return candidates[0]!;
  if (candidates.length === 0) {
    throw new BoxRefusal(
      site === undefined
        ? `no deployment has a hostname; pass --site. Deployments: ${listing || "none"}`
        : `no deployment of "${site}". Deployments: ${listing || "none"}`,
    );
  }
  throw new BoxRefusal(
    site === undefined
      ? `several deployed sites; pass --site <composition>. Deployments: ${listing}`
      : `"${site}" is deployed on ${candidates.length} servers; box access by server is not supported yet`,
  );
}

export interface InspectResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * Run one command on the site's box as {@link INSPECT_ACCOUNT}. Throws
 * {@link BoxRefusal} for every state the caller fixes elsewhere (no key yet,
 * an unverified server, SSH failing).
 */
export async function runOnBox(opts: {
  site: string | undefined;
  /** 1 (read-only, default), or 2 / 3 inside a window the user opened. */
  tier: BoxTier;
  /** The command, given the site's composition id. */
  command: (compositionId: string) => string;
  stdin?: string;
}): Promise<InspectResult> {
  const deployment = await resolveSite(opts.site);

  const conversationId = readEnv("CONVERSATION_ID");
  if (
    conversationId !== undefined &&
    !/^[A-Za-z0-9_-]{1,80}$/.test(conversationId)
  ) {
    throw new BoxRefusal(
      `CONVERSATION_ID ${JSON.stringify(conversationId)} is not an id the box records ([A-Za-z0-9_-]{1,80})`,
    );
  }
  if (opts.tier !== 1 && conversationId === undefined) {
    throw new BoxRefusal(
      `tier ${opts.tier} runs only inside a window granted to an agent conversation (CONVERSATION_ID is not set)`,
    );
  }

  const pool = await openShortLivedClient("durable", MAIN_WORKTREE_NAME);
  const { server, health, window } = await (async () => {
    try {
      const db = drizzle(pool);
      const [s] = await db
        .select()
        .from(_deployServers)
        .where(
          eq(_deployServers.id, deployServerIdKind.key(deployment.serverId)),
        );
      const [h] = await db
        .select()
        .from(serverHealth.table)
        .where(eq(serverHealth.table.serverId, deployment.serverId));
      // A window is main's record (privileged_grants), read where the
      // server is: the box verifies what it holds, this only finds it.
      const w =
        opts.tier === 1 || conversationId === undefined
          ? null
          : await readBoxWindow(db, {
              conversationId,
              serverId: deployment.serverId,
              site: deployment.compositionId,
              tier: opts.tier,
            });
      return { server: s, health: h, window: w };
    } finally {
      await pool.end();
    }
  })();
  if (!server) {
    throw new BoxRefusal(
      `deployment ${deployment.id} names server ${deployment.serverId}, which is not registered`,
    );
  }
  // Same rule as deploy: connect only to the host key the probe pinned.
  if (health?.hostKeyLine == null) {
    throw new BoxRefusal(
      `server "${server.name}" has no pinned SSH host key — run "Verify connection" on it in the Deploy app.`,
    );
  }

  // As the checkout it was invoked from, never as main: the inspect key is
  // `readable` (every checkout's agents use it), so no claim to be main is
  // needed — and a worktree's CLI claiming main would be handed main's
  // main-only secrets too.
  provideHostServicesUnbooted([
    SecretStore.provide(
      centralSecretStoreFor(await checkoutNamespace(REPO_ROOT)),
    ),
  ]);
  const key = await readTierKey(opts.tier, server.id);
  if (key.kind === "missing") {
    throw new BoxRefusal(
      `server "${server.name}" has no tier-${opts.tier} key yet: it is minted and installed by the next deploy (converge) of "${deployment.compositionId}".`,
    );
  }

  const command = opts.command(deployment.compositionId);
  const ask = `request_box_window({ site: "${deployment.compositionId}", tier: ${opts.tier}, reason })`;
  let request: string;
  if (opts.tier === 1) {
    request = encodeInspectRequest({ conversationId, command });
  } else {
    if (window === null || window.kind === "none")
      throw new BoxRefusal(
        `${NO_WINDOW}: you hold no open tier-${opts.tier} window on ${deployment.compositionId}'s box. Ask the user for one with the MCP tool ${ask}, then end your turn.`,
      );
    if (window.kind === "other")
      throw new BoxRefusal(
        `${NO_WINDOW}: your box window ${window.grant.id} is ${window.grant.state} for tier ${window.grant.boxTier} on ${window.grant.boxSite}${window.grant.state === "requested" ? " (waiting for the user: end your turn)" : ""}. Hand it back with release_box_window and ask with ${ask}.`,
      );
    const auth: WindowAuth = {
      statement: window.statement,
      ...(JSON.parse(window.assertion) as Omit<WindowAuth, "statement">),
    };
    request = encodeWindowRequest({
      // A tier-2 / tier-3 call always has one (checked above).
      conversationId: conversationId ?? "",
      grantId: window.grant.id,
      command,
      auth,
    });
  }
  const user =
    opts.tier === 1
      ? INSPECT_ACCOUNT
      : opts.tier === 2
        ? siteAccount(deployment.compositionId)
        : "root";
  const limitSec =
    opts.tier === 1 ? INSPECT_LIMITS.timeoutSec : WINDOW_LIMITS.timeoutSec;
  const result = await sshRun(
    {
      host: server.host,
      port: server.port,
      user,
      privateKey: key.privateKey,
      hostKey: { mode: "pinned", knownHostsLine: health.hostKeyLine },
      // The box kills the command at its own limit; this only bounds a hang.
      timeoutMs: (limitSec + 30) * 1000,
    },
    [request],
    opts.stdin === undefined ? undefined : { stdin: opts.stdin },
  );
  if (!result.ok) {
    const hint =
      result.kind === "auth"
        ? ` — ${user} does not accept this key yet: the next deploy (converge) of "${deployment.compositionId}" installs it.`
        : "";
    throw new BoxRefusal(
      `SSH to ${server.name} as ${user} failed (${result.kind}): ${result.message}${hint}\n${result.stderr}`,
    );
  }
  const split = splitInspectStderr(
    result.stderr,
    opts.tier === 1 ? INSPECT_EXIT_TRAILER : WINDOW_EXIT_TRAILER,
  );
  if (split.exitCode === null && result.stderr.includes(`${NO_WINDOW}:`)) {
    throw new BoxRefusal(
      `the box refused the window: ${result.stderr.trim()}\nIf it closed or ran out, ask again with ${ask}.`,
    );
  }
  if (split.exitCode === null) {
    throw new BoxRefusal(
      `the box answered without its exit trailer — the command may not have run:\n${result.stderr}`,
    );
  }
  return {
    stdout: result.stdout,
    stderr: split.stderr,
    exitCode: split.exitCode,
  };
}

/** Print a result the CLI way and exit with the command's own code. */
export function emit(result: InspectResult, out: string | undefined): never {
  if (out !== undefined) {
    writeFileSync(out, result.stdout);
    process.stderr.write(
      `wrote ${Buffer.byteLength(result.stdout)} bytes to ${out}\n`,
    );
  } else {
    process.stdout.write(result.stdout);
  }
  if (result.stderr !== "") {
    process.stderr.write(
      result.stderr.endsWith("\n") ? result.stderr : `${result.stderr}\n`,
    );
  }
  process.exit(result.exitCode);
}

/** Run an action, turning a refusal into one stderr line and exit 2. */
export async function asCli(action: () => Promise<never>): Promise<never> {
  try {
    return await action();
  } catch (err) {
    if (err instanceof BoxRefusal) {
      process.stderr.write(`box: ${err.message}\n`);
      process.exit(2);
    }
    throw err;
  }
}

/** The `--tier` option as a tier, refusing anything else. */
export function parseTier(
  raw: string | undefined,
  allowed: readonly BoxTier[],
): BoxTier {
  if (raw === undefined) return 1;
  const tier = Number(raw);
  if (!(allowed as readonly number[]).includes(tier))
    throw new BoxRefusal(`--tier is one of ${allowed.join(", ")}, not ${raw}`);
  return tier as BoxTier;
}
