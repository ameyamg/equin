import { defineIdKind, type IdOf } from "@plugins/ids/core";

/** A deck (`flashcards_decks.id`). Stamped, so an agent can name it to the tools. */
export const deckIdKind = defineIdKind({ prefix: "fcdeck", label: "Deck" });
export type DeckId = IdOf<typeof deckIdKind>;

/** A node of a deck's topic tree — a group, a lesson, a topic (`flashcards_nodes.id`). */
export const nodeIdKind = defineIdKind({
  prefix: "fcnode",
  label: "Deck section",
});
export type NodeId = IdOf<typeof nodeIdKind>;

/** A card (`flashcards_cards.id`). Kept across edits, so its memory survives them. */
export const cardIdKind = defineIdKind({ prefix: "fccard", label: "Card" });
export type CardId = IdOf<typeof cardIdKind>;
