import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: [
      "web/components/iceberg-section.tsx",
      "web/internal/iceberg/scene.ts",
    ],
    kind: "sanctioned",
    reason:
      "The iceberg is its own imperative scene: it animates the layers it opens itself, so its triggers answer to the scene, not a fold primitive.",
  },
] satisfies Exemptions;
