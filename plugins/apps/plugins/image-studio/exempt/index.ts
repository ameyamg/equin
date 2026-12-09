import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["plugins/gallery/web/components/prompt-bar.css"],
    kind: "local-part",
    part: "PromptDock",
    reason:
      "The gallery's floating prompt bar: a glass card centred over the bottom of the tiles, under a fade, holding the prompt field over a row of setting pills and the Generate button — an overlay composer no part draws.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["plugins/canvas/web/components/canvas-screen.css"],
    kind: "local-part",
    part: "CanvasStage",
    reason:
      "The canvas's stage column (the request's images as large as fit, its caption and the thread's history strip, inset from the thread beside it) and the history's step chips, ringed around their thumbnails.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["plugins/canvas/web/components/thread-side.css"],
    kind: "local-part",
    part: "ThreadComposer",
    reason:
      "The canvas's empty thread: the first-message composer sits at the foot of the thread column, inset from its edges, until a thread exists and AgentThread takes the column.",
  },
] satisfies Exemptions;
