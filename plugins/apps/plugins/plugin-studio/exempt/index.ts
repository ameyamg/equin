import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "plugins/compositions/plugins/release/plugins/release-logs/web/components/release-log-section.tsx",
      "plugins/compositions/web/components/compositions-list.tsx",
      "plugins/compositions/web/components/diff-delta.tsx",
      "plugins/contributions/web/components/contributions-view.tsx",
      "plugins/explorer/web/components/explorer-view.tsx",
      "plugins/graph/web/components/graph-view.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "A pane's own content still states an inset: the strips above a list (the compositions list's block padding and rail-follow rows, the explorer's stats band, the contributions pane's tab and filter strips), the graph canvas's floating controls, a diff chip and a log section's foot. Every pane of this app's own plugins is on the pane part; the rest of the app is linted.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: ["plugins/compositions/web/components/compositions-list.tsx"],
    kind: "debt",
    task: "task-1796601568-etl7n6",
    reason:
      "A strip in or beside a DataView that must stand on the list's gutter (a custom toolbar, a notice, a strip above the list): DataView hands feature code a raw band, and no surface part pays for it. Goes when DataView pays for its own slots, or when a part places a strip on the text edge without changing its block padding.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: [
      "plugins/explorer/plugins/membership/web/components/membership-band.tsx",
      "plugins/explorer/plugins/child-count/web/components/child-count-badge.tsx",
    ],
    kind: "debt",
    task: "task-1797265988-y6tk5z",
    reason:
      "Hand-built hover reveal (hidden at rest, shown on hover) that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
