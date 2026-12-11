import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { installEgressAudit } from "./internal/audit";

export default {
  description:
    "The egress audit, desktop-only and report-only: at boot it wraps the backend's fetch so every outbound call is judged against the external-service catalogue — a host no service declares files egress-undeclared-host, a paid service's host reached around its metered client files egress-bypass (once per host and caller). The census of every third party equin calls; it refuses nothing until that census is clean.",
  onReadyBlocking: () => {
    installEgressAudit();
  },
} satisfies MachinePluginDefinition;
