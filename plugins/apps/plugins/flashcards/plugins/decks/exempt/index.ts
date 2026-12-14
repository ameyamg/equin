import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/card-face.css"],
    kind: "local-part",
    part: "CardFace",
    reason:
      "A card's face with its attachments and folds inside the round's card (prototype proto-1796941087-qzib19, .ans and its folded Explain / Details): the gap between an attachment and its face, the folds' words and the opened fold's paragraphs — a card's own content, which no shared surface part draws.",
  },
] satisfies Exemptions;
