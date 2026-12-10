import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "cancellation/no-anonymous-abort",
    paths: ["core/internal/compat.ts"],
    kind: "sanctioned",
    reason:
      "anySignal is AbortSignal.any spelled for the floor: its controller aborts only with the reason of the signal that aborted first, never the platform's anonymous one.",
  },
] satisfies Exemptions;
