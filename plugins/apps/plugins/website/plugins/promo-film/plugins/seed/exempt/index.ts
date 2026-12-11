import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: [
      "machine/internal/story/deploy.ts",
      "machine/internal/story/piece.ts",
    ],
    kind: "sanctioned",
    reason:
      "The film's made-up story as text: the stand-in site's referrers (Google, Hacker News, GitHub, Reddit, t.co) and the Mutopia edition's source and licence page, shown in a transcript. The score and MIDI are committed fixtures; nothing here is fetched.",
  },
] satisfies Exemptions;
