import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "data-view/no-view-activation-props",
    paths: ["web/components"],
    kind: "debt",
    task: "task-1797340688-hcbqmq",
    reason:
      "Its cards draw their own activating element (role, tabIndex, Enter / Space) until they move onto useDataViewRowStop with geometric arrows (part 5 of the arrow-keys plan).",
  },
] satisfies Exemptions;
