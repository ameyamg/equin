import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/code-block.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The folded code block's summary button is a hand-written trigger; A4 moves it onto useCollapsible's trigger bag.",
  },
] satisfies Exemptions;
