import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import type { SshTarget } from "@plugins/infra/plugins/ssh/server";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { serverHealth } from "@plugins/apps/plugins/deploy/plugins/health/server";
import { readTierKey } from "./inspect-key";

/**
 * How main reaches a server's box as root through its tier-3 key (whose
 * forced command, window-shell, takes a window close or an approver change
 * without a window), or why it cannot: no such server, no tier-3 key yet, or
 * no pinned host key — each meaning converge never installed tier 3 there.
 */
export async function tier3Target(
  serverId: string,
): Promise<
  | { kind: "ready"; name: string; ssh: SshTarget }
  | { kind: "none"; why: string }
> {
  const [server] = await db
    .select()
    .from(_deployServers)
    .where(eq(_deployServers.id, deployServerIdKind.key(serverId)));
  if (!server) return { kind: "none", why: "no such server" };
  const [health] = await db
    .select()
    .from(serverHealth.table)
    .where(eq(serverHealth.table.serverId, serverId));
  if (health?.hostKeyLine == null)
    return { kind: "none", why: "no pinned host key" };
  const key = await readTierKey(3, serverId);
  if (key.kind === "missing") return { kind: "none", why: "no tier-3 key" };
  return {
    kind: "ready",
    name: server.name,
    ssh: {
      host: server.host,
      port: server.port,
      user: "root",
      privateKey: key.privateKey,
      hostKey: { mode: "pinned", knownHostsLine: health.hostKeyLine },
      timeoutMs: 30_000,
    },
  };
}
