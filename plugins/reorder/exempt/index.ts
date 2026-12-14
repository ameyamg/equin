import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/internal/area-writes.ts"],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — useAreaWrites (its hand-written memoization cannot be preserved).",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 5 files state their own insets (padding or margin classes, rail-*, <Inset>). The entry goes when this app is built from parts.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: [
      "plugins/node-types/plugins/divider/web/components/divider-box.tsx",
    ],
    kind: "debt",
    task: "task-1796601568-etl7n6",
    reason:
      "Opens a region of its own at a distance that is not its surface's, which its children read (rows that follow, a state on a hand-padded edge, a table that bleeds). No surface part states that distance; a padding class in its place would double a follower placed inside. Goes when the box is a surface (a card, a pane layout) or the parts export a region placement.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: [
      "plugins/editor/web/internal/items.tsx",
      "plugins/node-types/web/components/remove-node-button.tsx",
    ],
    kind: "debt",
    task: "task-1797265999-7v6xdn",
    reason:
      "Hand-built hover reveal (hidden at rest, shown on hover) that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
