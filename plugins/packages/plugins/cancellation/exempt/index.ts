import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "cancellation/no-anonymous-abort",
    paths: ["core/internal/cancellation.ts"],
    kind: "sanctioned",
    reason:
      "The primitive itself: the one controller createCancellation makes, aborted only with a CancelledByCaller.",
  },
] satisfies Exemptions;
