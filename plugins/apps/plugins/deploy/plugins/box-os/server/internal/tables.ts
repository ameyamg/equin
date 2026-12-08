import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { defineExtension } from "@plugins/infra/plugins/entity-extensions/server";
import { boxOsShape } from "../../core";

// Per-server OS state: the last probe. An entity extension, like the
// reachability verdict beside it (`health`): probe-written state with its own
// writer and lifecycle, deleted with the server.
export const boxOs = defineExtension(_deployServers, "os", boxOsShape, {
  touchedBy: { checkedAt: false },
});
// Re-exported so drizzle-kit discovers the underlying pgTable.
export const _deployServersOsExt = boxOs.table;
