import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/field-faces.css"],
    kind: "local-part",
    part: "MarkedFace",
    tried: [
      {
        part: "primitives/css/scroll",
        lacks:
          "the sideways scroller is KaTeX's own .katex-display element, inside HTML KaTeX renders: there is no element of ours to wrap in a Scroll",
      },
      {
        part: "primitives/markdown",
        lacks:
          "an answer's bullets and line are the deck's marked field, sized and indented as the prototype's .ans; Markdown draws prose in the app's reading type",
      },
    ],
    reason:
      "A card's field values inside the round's card (prototype proto-1796941087-qzib19, .ans .f-a / .ans ul / .fig): an answer's bullets indented as the mock draws them, a figure's or an image's gap above the face it is attached to, a list's label before its items in a fold — a card's own content, which no shared surface part draws.",
  },
] satisfies Exemptions;
