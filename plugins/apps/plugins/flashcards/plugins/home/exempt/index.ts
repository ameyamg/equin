import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/deck-card.css"],
    kind: "local-part",
    part: "DeckCard",
    reason:
      "A deck card (prototype proto-1796941087-qzib19, .deck): a raised card whose head row (name, picked sections, Play) and open body (what to study, the round's size, Play) are inset from its rounded edges, with the known strip running edge to edge between them — no shared part draws a card that is a list row and opens in place.",
  },
  {
    rule: "surface-parts:no-spacing-in-feature-css",
    paths: ["web/components/section-picker.css"],
    kind: "local-part",
    part: "SectionPicker",
    reason:
      "The section picker's lines (prototype .tn): each a hover pill bleeding past the column by its own inset, a level's caret and tri-state box indented under its parent's — a picker row no tree part draws.",
  },
] satisfies Exemptions;
