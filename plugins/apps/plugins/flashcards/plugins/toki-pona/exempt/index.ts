import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/toki-pona-ask.css"],
    kind: "local-part",
    part: "TokiPonaAskLine",
    tried: [
      {
        part: "primitives/css/grid",
        lacks:
          "Grid's tracks are equal (cols) or sized from one cell width; the row is three unequal tracks (the glyphs, the words over their English, the play button) and the play button centres its icon",
      },
      {
        part: "primitives/css/row",
        lacks:
          "Row is an interactive list row; this is a bordered, read-only line inside a reply, holding a play button of its own",
      },
    ],
    reason:
      "A Toki Pona row of the ask thread's replies (prototype proto-1796941087-qzib19, .gl / .spk): the sentence's glyphs, its words over their English and a round play button in one bordered row — a part only this kind draws.",
  },
] satisfies Exemptions;
