import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/deck-card.css"],
    kind: "local-part",
    part: "DeckCard",
    tried: [
      {
        part: "primitives/css/surface-parts",
        lacks:
          "Part.Card's head is the app's section header row and its body a column under it; the deck card is a list row that opens in place, its known strip running edge to edge between head and body, and its foot sticky to the page",
      },
      {
        part: "primitives/section-card",
        lacks:
          "SectionCard folds a titled body under its header; the deck card's head carries its picked sections and a Play button, and its body is what to study with a second Play",
      },
    ],
    reason:
      "A deck card (prototype proto-1796941087-qzib19, .deck): a raised card whose head row (name, picked sections, Play) and open body (what to study, the round's size, Play) are inset from its rounded edges, with the known strip running edge to edge between them — no shared part draws a card that is a list row and opens in place.",
  },
] satisfies Exemptions;
