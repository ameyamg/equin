import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "theme-engine:contrast-floors",
    // The barrel contributing the theme (ThemeEngine.Theme).
    paths: ["web/index.ts"],
    kind: "debt",
    task: "task-1797377563-rets3r",
    reason:
      "The deploy-graphite theme sets primaryText (4.18:1 on the card) and chart-3 / chart-5 (2.87 and 1.90:1) under their contrast floors; kept as written until the user picks readable values.",
  },
] satisfies Exemptions;
