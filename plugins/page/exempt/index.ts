import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 41 files state their own insets (padding or margin classes, rail-*, <Inset>). The entry goes when this app is built from parts.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: [
      "plugins/editor/web/components/block-rail.tsx",
      "plugins/container/web/components/container-corner-label.tsx",
    ],
    kind: "debt",
    task: "task-1797265997-1oi9sh",
    reason:
      "Hand-built hover reveal (hidden at rest, shown on hover) that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
