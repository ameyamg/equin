import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { installEgressAudit } from "./internal/audit";

export default {
  description:
    "The egress audit, desktop-only and report-only: at boot it wraps the backend's fetch so every outbound call is judged against the external-service catalogue — a host no service declares files egress-undeclared-host, a paid service's host reached around its metered client files egress-bypass (once per host and caller), and a provider refusal (429, or a 403 naming a rate or quota limit) of any call made around every client files billing-refused for the host's service or the undeclared host — a client records its own calls' refusals. The census of every third party equin calls; it refuses nothing until that census is clean.",
  onReadyBlocking: () => {
    installEgressAudit();
  },
} satisfies MachinePluginDefinition;
