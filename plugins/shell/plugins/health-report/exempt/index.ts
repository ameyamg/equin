import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "react-compiler:no-silent-skips",
    paths: [
      "web/components/health-row.tsx",
      "web/components/status-probes.tsx",
    ],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — health-row.tsx: InfoRowView (calls a hook carried as a value); status-probes.tsx: StatusProbe (calls a hook carried as a value).",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/health-row.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The health row picks aria-expanded out of the trigger bag by hand (to leave the warm handlers out); A4 settles how it takes the bag.",
  },
] satisfies Exemptions;
