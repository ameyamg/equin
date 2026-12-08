import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "rail:tokens-only-shrink",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "The rail's own definition: its variable names, the class builder, the guard and the lint rules that name its classes. Deleted with the rail (research/2026-12-07-global-one-spacing-system-rail-deletion.md, task 10), not shrunk before.",
  },
] satisfies Exemptions;
