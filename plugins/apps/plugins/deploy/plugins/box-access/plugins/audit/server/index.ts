import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { agentAccessAuditServed } from "./internal/read-audit";

export default {
  description:
    "Serves deploy.box-access.audit: a server's box audit (keyed by server — a site's tab passes its deployment's server; a server that hosts no site is read the same way) read from the box's own journal (journalctl -t equin-inspect -t equin-window, the newest 1000 entries) over SSH as equin-inspect with the server's inspect key, when a reader asks (a snapshot value: on mount and on Refresh) — each start entry paired with its run's end and queries, every entry's writer checked against the account its scripts write as (flagged, never dropped); every state the user fixes elsewhere (no pinned host key, no inspect key yet, SSH failing, an unreadable answer) a typed unreadable answer.",
  contributions: [...agentAccessAuditServed.declare],
} satisfies ServerPluginDefinition;
