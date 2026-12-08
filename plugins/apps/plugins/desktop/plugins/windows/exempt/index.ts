import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "react-compiler:no-silent-skips",
    paths: [
      "web/components/floating-foreground.tsx",
      "web/components/floating-tabs-bridge.tsx",
      "web/components/window-snapshot.tsx",
      "web/floating-placement.tsx",
    ],
    kind: "debt",
    task: "task-1795087496-4w8ni5",
    reason:
      "Left uncompiled by the React Compiler — floating-foreground.tsx: FloatingForeground (an eslint-disable of a react-hooks rule in it makes the compiler skip it); floating-tabs-bridge.tsx: FloatingTabsBridge (an eslint-disable of a react-hooks rule in it makes the compiler skip it); window-snapshot.tsx: WindowSnapshot (an eslint-disable of a react-hooks rule in it makes the compiler skip it); floating-placement.tsx: FloatingChrome (calls a hook carried as a value).",
  },
  {
    rule: "css-var-safety/no-raw-css-var-write",
    paths: ["web/components/window-snapshot.tsx"],
    kind: "sanctioned",
    reason:
      "pinResolvedTokens copies every custom property the window resolves (whatever theme tokens and app vars it carries, names it cannot know) onto its snapshot clone's root, so the clone, mounted under the desktop's theme scope, paints in the window's own. A copy, not a writer: each name keeps the reach its owner declared, and the clone's descendants read them through inheritance as the window's did.",
  },
] satisfies Exemptions;
