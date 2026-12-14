import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-part-pane-in-feature",
    paths: [
      "plugins/pane/web/components/pane-chrome.tsx",
      "plugins/css/plugins/surface-parts",
    ],
    kind: "sanctioned",
    reason:
      "The two places a `Part.Pane` is written: `PaneChrome` (its `layout` prop renders the pane's body) and the surface parts' own exhibits, stages with no pane.",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: primitives and ui components are where spacing is owned. Surfaces, parts and leaves state the insets feature code may not.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: the stylesheets of primitives and ui components are where spacing is owned.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: the rail is what the shared primitives and ui components are built on (overlay hosts, sidebar, DataView, DataTable, Loading, Placeholder, the surface parts). They are the only code that writes a rail class.",
  },
  {
    rule: "css:no-hand-built-shape:grid",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: the shared parts that draw grids, scrollers and hover reveals (Grid, Scroll, hover-reveal, RowActions, DataView) live here, and their own CSS and classes are how they draw them.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: the shared parts that draw grids, scrollers and hover reveals (Grid, Scroll, hover-reveal, RowActions, DataView) live here, and their own CSS and classes are how they draw them.",
  },
] satisfies Exemptions;
