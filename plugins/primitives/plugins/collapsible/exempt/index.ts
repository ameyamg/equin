import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "line/no-raw-single-line-provider",
    paths: ["web/internal/collapsible.tsx"],
    kind: "sanctioned",
    reason:
      "Collapsible's header is a line container this primitive implements.",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/internal/use-collapsible.ts", "web/internal/collapsible.tsx"],
    kind: "sanctioned",
    reason:
      "The block fold's trigger bags: useCollapsible mints aria-expanded with the fold token its FoldMotion draws, and CollapsibleTrigger spreads it.",
  },
] satisfies Exemptions;
