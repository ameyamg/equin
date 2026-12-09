import noAnonymousAbort from "./no-anonymous-abort";
import type { LintContribution } from "@plugins/framework/plugins/tooling/plugins/lint/core";

export default {
  name: "cancellation",
  rules: {
    // Browser code cancels its own work with a reason it owns: createCancellation.
    "no-anonymous-abort": noAnonymousAbort,
  },
  // A test may drive a raw controller; generated files run nothing.
  outOfScope: {
    "no-anonymous-abort": ["test", "research", "generated"],
  },
} satisfies LintContribution;
