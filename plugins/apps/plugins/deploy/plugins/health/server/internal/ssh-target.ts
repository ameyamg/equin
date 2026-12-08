import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import type { SshEndpoint } from "@plugins/infra/plugins/ssh/server";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { serverHealth } from "./tables";

export type DeployServerRow = typeof _deployServers.$inferSelect;

/**
 * How a caller treats a server whose host key was never pinned.
 *
 * - `learn-if-unpinned` — trust-on-first-use. Only the connection check may ask
 *   for it, because only the check persists what it learned (a learn that is
 *   not persisted trusts a different host on every call).
 * - `require-pinned` — every other reader of the box: refuse until the check
 *   has verified the connection once.
 */
export type HostKeyPolicy = "learn-if-unpinned" | "require-pinned";

export type ServerSshEndpointResult<P extends HostKeyPolicy = HostKeyPolicy> =
  | {
      kind: "ready";
      server: DeployServerRow;
      /** Where and as whom, and the host-key rule — no credential. */
      endpoint: SshEndpoint;
      /** The pin as it stood when the endpoint was built (null only under `learn-if-unpinned`). */
      pinnedHostKey: string | null;
    }
  | { kind: "not-found" }
  /** `require-pinned` and the connection was never verified — absent from the type under `learn-if-unpinned`. */
  | (P extends "require-pinned" ? { kind: "unpinned" } : never);

/**
 * The one construction of "where do I SSH into registered server `serverId`,
 * and how is its host key judged": the registry row's address and login user,
 * and the host-key policy derived from the pin this plugin records. Shared by
 * the connection check and every plugin that runs a command on the box, so
 * the address and host-key rules cannot drift between them.
 *
 * It carries NO credential, on purpose: which key dials is each caller's own
 * (the connection check and deploys: the deploy key, through
 * `withServerDeployAgent` in `servers` — never its bytes; read-only box access:
 * its own restricted key). The deploy key is root on the box, and a shared
 * resolver that handed it out is how every reader of the box came to hold it
 * (research/2026-11-25-global-box-investigation-access.md §5).
 */
export async function resolveServerSshEndpoint<P extends HostKeyPolicy>(
  serverId: string,
  policy: P,
  opts: { timeoutMs?: number } = {},
): Promise<ServerSshEndpointResult<P>> {
  const [server] = await db
    .select()
    .from(_deployServers)
    .where(eq(_deployServers.id, deployServerIdKind.key(serverId)));
  if (!server) return { kind: "not-found" };

  const existing = await serverHealth.get(serverId);
  const pinnedHostKey = existing?.hostKeyLine ?? null;
  if (!pinnedHostKey && policy === "require-pinned") {
    // `P` is exactly "require-pinned" on this branch; TS cannot narrow a type
    // parameter from a value comparison.
    return { kind: "unpinned" } as ServerSshEndpointResult<P>;
  }

  return {
    kind: "ready",
    server,
    pinnedHostKey,
    endpoint: {
      host: server.host,
      port: server.port,
      user: server.sshUser,
      // Trust-on-first-use: learn the host key on the first successful check,
      // then require an exact match forever after.
      hostKey: pinnedHostKey
        ? { mode: "pinned", knownHostsLine: pinnedHostKey }
        : { mode: "learn" },
      timeoutMs: opts.timeoutMs,
    },
  };
}
