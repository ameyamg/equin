import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 7 files state their own insets (padding or margin classes, rail-*, <Inset>). The entry goes when this app is built from parts.",
  },
  {
    rule: "networking/no-page-transport",
    paths: ["web/internal/app-families.tsx"],
    kind: "sanctioned",
    reason:
      "Page-wide app set: the family members store is one per page (fed by a scope: \"page\" Core.Root), so before that feed has rendered it seeds from the page's own live cache, where the boot snapshot put the members — the tab set's first render then boots a member's URL onto its member.",
  },
] satisfies Exemptions;
