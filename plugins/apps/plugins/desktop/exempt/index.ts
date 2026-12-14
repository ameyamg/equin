import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 8 files state their own insets (padding or margin classes, rail-*, <Inset>). The entry goes when this app is built from parts.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: [
      "plugins/windows/web/components/window-tab-strip.tsx",
      "plugins/shelf/web/components/pager.tsx",
      "plugins/shelf/web/components/peek-thumbs.tsx",
    ],
    kind: "debt",
    task: "task-1797265980-2vvkz5",
    reason:
      "Hand-built hover reveal (hidden at rest, shown on hover) that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
