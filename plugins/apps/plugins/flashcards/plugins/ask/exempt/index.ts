import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/ask.css"],
    kind: "local-part",
    part: "AskThread",
    reason:
      "The ask thread (prototype proto-1796941087-qzib19, .ask-btn / .pane.ask / .ctx / .thread / .past / .m-me / .m-ai / .bottom): a bubble inset in the card's corner, a strip inset from the pane's edges, chat bubbles with a tail corner, suggestion pills and a field with its send button — none of which a shared surface part draws.",
  },
] satisfies Exemptions;
