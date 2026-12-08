import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "css-var-safety/no-raw-css-var-write",
    paths: ["web/internal/script-var.ts"],
    kind: "sanctioned",
    reason:
      "The declared var's handle: the one place a script write of a custom property is spelled, after its reach is known.",
  },
] satisfies Exemptions;
