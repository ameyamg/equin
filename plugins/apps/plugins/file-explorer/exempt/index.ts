import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: [
      "plugins/browser/web/components/file-browser-header.tsx",
      "plugins/browser/web/components/file-browser.tsx",
      "plugins/browser/web/components/file-tree.tsx",
      "plugins/places/web/components/places-sidebar.tsx",
      "plugins/places/web/components/storage-meter.tsx",
    ],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Content that still states its own insets: the browser's header and listing rows, the tree, the Places sidebar and its storage meter. Every Files pane drawn in a PaneChrome is on the pane part (layout fill, rollout batch 5); the previewed document's reading inset is the renderer's (a sub-theme), not the pane's. The rest of the app is linted.",
  },
] satisfies Exemptions;
