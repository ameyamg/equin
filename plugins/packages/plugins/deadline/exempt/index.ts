import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "cancellation/no-anonymous-abort",
    paths: ["core/internal/awake-deadline.ts"],
    kind: "sanctioned",
    reason:
      "awakeDeadlineSignal aborts with its own reason (a TimeoutError DOMException, as AbortSignal.timeout does), never the platform's anonymous one.",
  },
] satisfies Exemptions;
