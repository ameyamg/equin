import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/round.css"],
    kind: "local-part",
    part: "RoundScreen",
    reason:
      "The round (prototype proto-1796941087-qzib19, .study / .card / .answers / .pane / .done): a chromeless full-surface screen — a 680px study column with its own top bar, a bare card inset from its rounded edges with a dashed rule over the answer, a grid of three answer buttons, a 400px side pane sliding in at the right, and the centred finish column — none of which a shared surface part draws.",
  },
] satisfies Exemptions;
