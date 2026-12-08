import noRawCssVarWrite from "./no-raw-css-var-write";
import type { LintContribution } from "@plugins/framework/plugins/tooling/plugins/lint/core";

export default {
  name: "css-var-safety",
  rules: {
    "no-raw-css-var-write": noRawCssVarWrite,
  },
  // Sanctioned exemptions only: the declared var's own handle, and a writer
  // of names it does not know (a frame agent's caller-named vars).
  noDebt: ["no-raw-css-var-write"],
} satisfies LintContribution;
