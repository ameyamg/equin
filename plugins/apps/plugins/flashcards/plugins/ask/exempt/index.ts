import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/ask.css"],
    kind: "local-part",
    part: "AskThread",
    tried: [
      {
        part: "primitives/css/surface-parts",
        lacks:
          "Part.Panel's header is a bar in the panel's type and pad; the thread's head is the prototype's 20px serif title with its own close button, and its context strip and composer sit at the prototype's insets from the side pane's edges",
      },
      {
        part: "primitives/css/grid",
        lacks:
          "Grid's tracks are equal (cols) or sized from one cell width; the context strip's are a flexible column and an auto one, the eye spanning both rows",
      },
      {
        part: "primitives/css/working-dots",
        lacks:
          "WorkingDots moves its dots; the prototype's waiting dots blink in place, in the reply's own colour",
      },
    ],
    reason:
      "The ask thread (prototype proto-1796941087-qzib19, .ask-btn / .pane.ask / .ctx / .thread / .past / .m-me / .m-ai / .bottom): a bubble inset in the card's corner, a strip inset from the pane's edges, chat bubbles with a tail corner, suggestion pills and a field with its send button — none of which a shared surface part draws.",
  },
] satisfies Exemptions;
