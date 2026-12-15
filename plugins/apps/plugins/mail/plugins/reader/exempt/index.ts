import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: ["machine/internal/image.ts"],
    kind: "sanctioned",
    reason:
      "The SVG XML namespace (www.w3.org/2000/svg): an identifier, never fetched.",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/thread-reader.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The thread reader's show-all, message fold and history toggles are hand-written triggers; A4 moves them onto useCollapsible's trigger bag.",
  },
] satisfies Exemptions;
