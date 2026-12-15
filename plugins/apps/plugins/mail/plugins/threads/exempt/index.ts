import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/mail-sidebar.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The sidebar's More toggle is hand-written; A4 moves it onto useCollapsible({ parts }).",
  },
] satisfies Exemptions;
