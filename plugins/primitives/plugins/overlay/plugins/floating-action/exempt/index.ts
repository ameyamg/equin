import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "layout/no-adhoc-layout",
    paths: ["web/internal/floating-action.tsx"],
    kind: "sanctioned",
    reason:
      "A layout primitive living outside `css/`: it owns the layout mechanics it spells.",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/internal/use-disclosure-intent.ts"],
    kind: "sanctioned",
    reason:
      "The floating action's hover disclosure: the primitive owns the panel it expands and its motion; aria-expanded is its root's state.",
  },
] satisfies Exemptions;
