import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/internal/use-row-fold.ts"],
    kind: "sanctioned",
    reason:
      "row-fold's disclosure(key) is the flat-list trigger: aria-expanded read from the open keys the fold diffs.",
  },
] satisfies Exemptions;
