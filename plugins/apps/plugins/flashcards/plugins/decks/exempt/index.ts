import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/card-face.css"],
    kind: "local-part",
    part: "CardFace",
    tried: [
      {
        part: "primitives/collapsible",
        lacks:
          "Collapsible is one trigger over its own body; the folds are a row of words under the answer that open one shared body, one fold at a time",
      },
      {
        part: "primitives/css/spacing",
        lacks:
          "Stack's gaps are ramp steps; the face, its attachment and its folds are set at the prototype's 4 / 6 / 8 / 10px",
      },
    ],
    reason:
      "A card's face with its attachments and folds inside the round's card (prototype proto-1796941087-qzib19, .ans and its folded Explain / Details): the gap between an attachment and its face, the folds' words and the opened fold's paragraphs — a card's own content, which no shared surface part draws.",
  },
  {
    rule: "collapsible/no-adhoc-disclosure-trigger",
    paths: ["web/components/card-face.tsx"],
    kind: "debt",
    task: "task-1797358691-23x03v",
    reason:
      "The answer side's extra-field folds: a hand-written trigger over a gate on a derived local; A4 moves them onto useCollapsible.",
  },
] satisfies Exemptions;
