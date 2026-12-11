import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/qa-face.css"],
    kind: "local-part",
    part: "QaFace",
    reason:
      "A question & answer card's faces inside the round's card (prototype proto-1796941087-qzib19, .ans .f-a / .ans ul / .fig): the answer's bullets indented as the mock draws them, the figure's gap above the answer, and the folded explanation and notes under it — a card's own content, which no shared surface part draws.",
  },
] satisfies Exemptions;
