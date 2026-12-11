import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/toki-pona-ask.css"],
    kind: "local-part",
    part: "TokiPonaAskLine",
    reason:
      "A Toki Pona row of the ask thread's replies (prototype proto-1796941087-qzib19, .gl / .spk): the sentence's glyphs, its words over their English and a round play button in one bordered row — a part only this kind draws.",
  },
] satisfies Exemptions;
