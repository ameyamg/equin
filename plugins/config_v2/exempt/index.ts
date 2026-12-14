import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "check-thread-safety/no-blocking-check-work",
    paths: ["check/overrides-authored.ts"],
    kind: "debt",
    task: "task-1793375830-dv7cez",
    reason:
      "Per-file synchronous work on the shared check thread (a blocking fs/process call made per item, or a direct maskSource / createSourceFile) that predates the rule; move it onto ctx.repo() / fs/promises and checks/core's maskedSource / parsedTsSource.",
  },
  {
    rule: "relocate:moved-plugins-unnamed",
    paths: ["core/internal/merge/merge-corpus.json"],
    kind: "sanctioned",
    reason:
      "The merge corpus is a verbatim record of config documents from git history: it names the plugin ids they held at the time, and rewriting them would no longer be what was merged.",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "plugins/auto-merge/web/components/auto-merge-banner.tsx",
      "plugins/auto-merge/web/components/auto-merge-nav.tsx",
      "plugins/config-link/web/components/config-popover-header.tsx",
      "plugins/settings/exhibits/internal/field-gallery.tsx",
      "plugins/settings/web/components/config-detail.tsx",
      "plugins/settings/web/components/conflict-diff.tsx",
      "plugins/settings/web/components/invalid-diff.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Content that still states its own insets (padding classes, rail-*): the conflict banners, diffs and raw view of the config detail pane, the auto-merge notices, the config popover header, an exhibit stage. The config list and detail panes are on the pane part. The rest of the app is linted.",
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
    rule: "rail/no-rail-in-feature",
    paths: [
      "plugins/settings/web/components/conflict-diff.tsx",
      "plugins/settings/web/components/invalid-diff.tsx",
    ],
    kind: "debt",
    task: "task-1796601568-etl7n6",
    reason:
      "Opens a region of its own at a distance that is not its surface's, which its children read (rows that follow, a state on a hand-padded edge, a table that bleeds). No surface part states that distance; a padding class in its place would double a follower placed inside. Goes when the box is a surface (a card, a pane layout) or the parts export a region placement.",
  },
  {
    rule: "css:no-hand-built-shape:grid",
    paths: ["plugins/auto-merge/web/components/auto-merge-review.css"],
    kind: "debt",
    task: "task-1797266013-nhrkgs",
    reason:
      "Hand-built grid in CSS that <Grid> (primitives/css/grid) draws; not yet moved onto it, or declared a local part naming what Grid lacks.",
  },
] satisfies Exemptions;
