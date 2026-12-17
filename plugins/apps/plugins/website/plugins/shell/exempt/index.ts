import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "theme-engine:contrast-floors",
    // The barrel contributing the theme (ThemeEngine.Theme).
    paths: ["web/index.ts"],
    kind: "debt",
    task: "task-1797377570-e1n4e9",
    reason:
      "The equin theme sets dark chart-4 and chart-5 at 2.74 and 2.13:1 on the card, under the 3:1 mark floor; kept as written until the user picks readable values.",
  },
] satisfies Exemptions;
