import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/pasted-text-block.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The pasted-text block's expand toggle is hand-written (a max-height class toggle, no fold); A4 moves it onto useCollapsible's trigger bag and FoldMotion.",
  },
] satisfies Exemptions;
