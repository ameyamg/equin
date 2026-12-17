import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "theme-engine:contrast-floors",
    // The barrel contributing the theme (ThemeEngine.Theme).
    paths: ["web/index.ts"],
    kind: "debt",
    task: "task-1797377568-k7wbg0",
    reason:
      "The flashcards theme sets light primaryText #e4572e at 3.27:1 on the page, under the 4.5:1 text floor; kept as written until the user picks a readable value.",
  },
] satisfies Exemptions;
