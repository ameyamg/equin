import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "boundaries/no-platform-api",
    paths: [
      "server/internal/checkout-root.ts",
      "server/internal/commit-values.ts",
      "server/internal/contained-path.ts",
      "server/internal/checkout-raw.ts",
      "server/internal/resolve-worktree-path.ts",
    ],
    kind: "debt",
    task: "task-1792338443-riwqev",
    reason: "not yet split into server/ + machine/",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "plugins/commit-detail/web/components/commit-diff-view.tsx",
      "plugins/commit-detail/web/components/commit-message.tsx",
      "plugins/file-resolve/web/internal/file-disambiguation.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Content that still states its own insets: the commit pane's message block and diff rows, and the file disambiguation list. The commit pane is on the pane part (layout fill, rollout batch 5). The rest of the plugin is linted.",
  },
] satisfies Exemptions;
