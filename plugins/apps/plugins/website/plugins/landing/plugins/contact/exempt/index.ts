import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/contact-reach.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The Get in touch button is a hand-written trigger over its form's FoldMotion; A4 moves it onto useCollapsible's trigger bag.",
  },
] satisfies Exemptions;
