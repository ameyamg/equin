import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: ["server/internal/search.ts"],
    kind: "sanctioned",
    reason:
      "Openverse asks anonymous clients to name a contact in their User-Agent: equin.ai is equin's own site, written in the header, never fetched. The host this file does fetch (api.openverse.org) is declared by this plugin's openverse service.",
  },
] satisfies Exemptions;
