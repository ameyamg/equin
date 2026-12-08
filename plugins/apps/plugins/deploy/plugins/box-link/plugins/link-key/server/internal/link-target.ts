import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import type { SshTarget } from "@plugins/infra/plugins/ssh/server";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { serverHealth } from "@plugins/apps/plugins/deploy/plugins/health/server";
import { LINK_ACCOUNT } from "../../core";
import { readLinkKey } from "./link-key";

/**
 * The SSH target of a box's link account: the server's address, the account
 * `equin-link` (never the server's login user), the link key, and the pinned
 * host key — the one the connection check verified. A link never learns a
 * host key: an unpinned server is refused before this is built.
 */
export function linkSshTarget(
  server: { host: string; port: number },
  privateKey: string,
  knownHostsLine: string,
  timeoutMs?: number,
): SshTarget {
  return {
    host: server.host,
    port: server.port,
    user: LINK_ACCOUNT,
    privateKey,
    hostKey: { mode: "pinned", knownHostsLine },
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

/**
 * How this computer reaches a server's gateway loopback ports, as far as it
 * resolved:
 *
 * - `ready` — the link target;
 * - `no-link-key` — no converge of the server's sites minted the link key
 *   yet: deploy one of them once (that installs the link account too);
 * - `unverified` — the server's host key was never pinned by a connection
 *   check, so its identity is unknown;
 * - `not-found` — the server is gone.
 */
export type LinkTargetResult =
  | { kind: "ready"; target: SshTarget }
  | { kind: "not-found" }
  | { kind: "no-link-key" }
  | { kind: "unverified" };

/**
 * The one construction of "how does this computer reach server `serverId`'s
 * loopback ports": shared by the box link's tunnels and host-query's reads
 * and writes, so the address, account, key and host-key rules cannot drift
 * between them. Reads Postgres and the key on every call (the key may only
 * be read when it is used).
 */
export async function resolveLinkTarget(
  serverId: string,
  opts: { timeoutMs?: number } = {},
): Promise<LinkTargetResult> {
  const [server] = await db
    .select({ host: _deployServers.host, port: _deployServers.port })
    .from(_deployServers)
    .where(eq(_deployServers.id, deployServerIdKind.key(serverId)));
  if (!server) return { kind: "not-found" };

  const pin = (await serverHealth.get(serverId))?.hostKeyLine ?? null;
  if (pin === null) return { kind: "unverified" };

  const key = await readLinkKey(serverId);
  if (key.kind === "missing") return { kind: "no-link-key" };

  return {
    kind: "ready",
    target: linkSshTarget(server, key.privateKey, pin, opts.timeoutMs),
  };
}
