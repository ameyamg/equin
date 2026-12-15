import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/components/icons-view.tsx"],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — TileRef (calls a hook carried as a value).",
  },
  {
    rule: "data-view/no-view-activation-props",
    paths: ["web/components/icons-view.tsx"],
    kind: "debt",
    task: "task-1797340688-hcbqmq",
    reason:
      "Its tiles keep their own activation and arrow keys until they move onto useDataViewRowStop with geometric arrows (part 5 of the arrow-keys plan).",
  },
] satisfies Exemptions;
