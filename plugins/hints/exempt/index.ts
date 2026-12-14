import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 3 files state their own insets (padding or margin classes, rail-*, <Inset>). The entry goes when this app is built from parts.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 1 stylesheet declares padding or margin. The entry goes when this app is built from parts.",
  },
  {
    rule: "css:no-hand-built-shape:grid",
    paths: ["web/components/hints.css"],
    kind: "debt",
    task: "task-1797266015-ld21we",
    reason:
      "Hand-built grid in CSS that <Grid> (primitives/css/grid) draws; not yet moved onto it, or declared a local part naming what Grid lacks.",
  },
] satisfies Exemptions;
