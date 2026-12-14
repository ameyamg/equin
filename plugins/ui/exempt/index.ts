import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: primitives and ui components are where spacing is owned. Surfaces, parts and leaves state the insets feature code may not.",
  },
  {
    rule: "rail/no-rail-in-feature",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: the rail is what the shared primitives and ui components are built on (overlay hosts, sidebar, DataView, DataTable, Loading, Placeholder, the surface parts). They are the only code that writes a rail class.",
  },
  {
    rule: "hover-reveal-safety/no-hand-hover-reveal",
    paths: ["."],
    kind: "sanctioned",
    reason:
      "Not feature code: the shared parts that draw grids, scrollers and hover reveals (Grid, Scroll, hover-reveal, RowActions, DataView) live here, and their own CSS and classes are how they draw them.",
  },
] satisfies Exemptions;
