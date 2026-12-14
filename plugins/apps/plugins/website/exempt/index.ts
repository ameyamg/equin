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
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 31 stylesheets declare padding or margin. The entry goes when this app is built from parts.",
  },
  {
    rule: "css:no-hand-built-shape:grid",
    paths: [
      "plugins/pages/plugins/apps/web/components/apps-gallery.css",
      "plugins/pages/plugins/foundations/web/internal/cards/crossapp.css",
      "plugins/pages/plugins/foundations/web/internal/cards/dataview.css",
      "plugins/pages/plugins/privacy/web/components/privacy.css",
      "plugins/pages/plugins/story/plugins/essay/web/components/story-essay.css",
      "plugins/pages/plugins/tips/web/components/tips.css",
      "plugins/pages/plugins/story/plugins/data-views/web/internal/styles.ts",
    ],
    kind: "debt",
    task: "task-1797266011-gglidt",
    reason:
      "Hand-built grid in CSS that <Grid> (primitives/css/grid) draws; not yet moved onto it, or declared a local part naming what Grid lacks.",
  },
  {
    rule: "css:no-hand-built-shape:sideways-scroll",
    paths: [
      "plugins/pages/plugins/story/plugins/data-views/web/internal/styles.ts",
    ],
    kind: "debt",
    task: "task-1797266011-gglidt",
    reason:
      'Hand-built sideways scroller in CSS that <Scroll axis="x"> (primitives/css/scroll) draws; not yet moved onto it.',
  },
  {
    rule: "css:no-hand-built-shape:hover-reveal",
    paths: [
      "plugins/pages/plugins/story/plugins/data-views/web/internal/styles.ts",
    ],
    kind: "debt",
    task: "task-1797266011-gglidt",
    reason:
      "Hand-built hover reveal in CSS that primitives/hover-reveal draws; not yet moved onto it.",
  },
] satisfies Exemptions;
