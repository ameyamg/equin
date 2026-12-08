import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { SiteTabs } from "@plugins/apps/plugins/deploy/plugins/deployments/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  AgentAccessTab,
  auditCommandPresentation,
} from "./components/agent-access-tab";

export { AgentAccessAuditList } from "./components/agent-access-tab";

export default {
  description:
    "Agent access tab of a site's page: every command agents ran on the site's box — as the read-only account equin-inspect (tier 1) and inside the tier-2 / tier-3 windows the user opened with a passkey (equin-window: each command, its end, its site-sql queries, the gate's refusals) — read back from the box's own journal with the inspect key when the tab opens and on Refresh (no local copy) — a DataView newest first: started, command, tier, window (the grant's pgr- chip, opening its card in Settings → Privileged access), conversation (a chip; this tab's own reads, no conversation and raw ssh named in words), outcome, written by, duration, output size; a By window view groups tier-2/3 commands by grant — under the server's name and when it was read; a typed sentence when the audit cannot be read (no pinned host key, no inspect key yet, SSH failing).",
  contributions: [
    SiteTabs.View({
      id: "agent-access",
      title: "Agent access",
      icon: symbol("terminal"),
      component: AgentAccessTab,
    }),
    auditCommandPresentation,
  ],
} satisfies PluginDefinition;
