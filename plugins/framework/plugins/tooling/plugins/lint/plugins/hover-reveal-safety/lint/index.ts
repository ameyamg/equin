import noUncoupledHoverReveal from "./no-uncoupled-hover-reveal";
import noHoverOnlyReveal from "./no-hover-only-reveal";
import noHandHoverReveal from "./no-hand-hover-reveal";
import type { LintContribution } from "@plugins/framework/plugins/tooling/plugins/lint/core";

export default {
  name: "hover-reveal-safety",
  rules: {
    "no-uncoupled-hover-reveal": noUncoupledHoverReveal,
  },
  // Class rules are factories over the one shared class-token walk.
  classRules: {
    "no-hover-only-reveal": noHoverOnlyReveal,
    "no-hand-hover-reveal": noHandHoverReveal,
  },
} satisfies LintContribution;
