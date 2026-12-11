import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/internal/status-line.tsx"],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — StatusReader (calls a hook carried as a value).",
  },
  {
    rule: "surface-parts/no-spacing-in-feature",
    paths: ["."],
    kind: "debt",
    task: "task-1795999952-4462c1",
    reason:
      "Not migrated to surface parts yet: 4 files state their own insets (padding or margin classes, rail-*, <Inset>). CompanionPanel's section stack also writes part-owed-keep: its padding is room around the sections, and the reorder divider between two of them still pays the surface's inset, so it stands where it does on main (without it the divider is 8px longer at each end, ba-1796919457-z87gkw, judged slightly worse by eye). The entry goes when this app is built from parts.",
  },
] satisfies Exemptions;
