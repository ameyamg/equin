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
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["plugins/gallery/web/components/feed-view.css"],
    kind: "local-part",
    part: "ComparisonCard",
    reason:
      "The Feed's comparison: one card holding the send's prompt over its lanes (one per (model, quality) pair, side by side), inset from its hairline like the mockup's card — no part draws a card of lanes.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["plugins/canvas/web/components/pair-tag.css"],
    kind: "local-part",
    part: "PairTag",
    reason:
      "A comparison picture's (model, quality) pill on its bottom-left corner: a glass capsule over the image, its dot and label inset from its rounded ends.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["plugins/canvas/web/components/model-mark.css"],
    kind: "local-part",
    part: "ModelMark",
    reason:
      "A model's mark (its emoji and short word) in a tile's top-left corner: a glass chip over the image, its content inset from its rounded ends.",
  },
] satisfies Exemptions;
