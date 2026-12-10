import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts/no-part-pane-in-feature",
    paths: ["web/components/projects-layout.tsx"],
    kind: "debt",
    task: "task-1796860101-tj2hyv",
    reason:
      "Compensates for: the pane router resolves panes by a compiled app's base path, so an app family's member (project.<id> at /projects/<id>, data read at run time) can own no pane — its page is the surface's whole body with no pane around it, the case Part.Pane is written directly for. Goes when a pane can belong to a family.",
  },
] satisfies Exemptions;
