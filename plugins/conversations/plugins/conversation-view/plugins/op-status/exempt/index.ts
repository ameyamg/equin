import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/op-status-banner.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "Hand-written trigger over a fold; A4 moves it onto useCollapsible's trigger bag.",
  },
] satisfies Exemptions;
