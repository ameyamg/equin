import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "spacer/no-split-slot-row",
    paths: ["web/components/browser-layout.tsx"],
    kind: "sanctioned",
    reason:
      "The browser toolbar's three slots (nav controls, the omnibox, actions) are different kinds of thing: the omnibox is a single growing occupant, not a movable item among the buttons.",
  },
  {
    rule: "react-compiler:no-silent-skips",
    paths: ["web/components/persist-tabs.tsx"],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — PersistBrowserTabs (unsupported syntax: Handle TryStatement without a catch clause).",
  },
  {
    rule: "theme-engine:contrast-floors",
    // The barrel contributing the theme (ThemeEngine.Theme).
    paths: ["web/index.ts"],
    kind: "debt",
    task: "task-1797377566-cofmrq",
    reason:
      "The browser theme sets primaryText #3b82f6 at 3.68:1 (light, on the page) and 3.91:1 (dark, on the card), under the 4.5:1 text floor; kept as written until the user picks a readable value.",
  },
] satisfies Exemptions;
