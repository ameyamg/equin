import { index, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import {
  defaultNow,
  defineEntity,
} from "@plugins/infra/plugins/entities/server";
import {
  cardsEntityRef,
  decksEntityRef,
  nodesEntityRef,
  placementsEntityRef,
} from "../../core";

// The decks' content and settings. A load-order leaf: no other plugin's
// tables. Kept in forks, backups and the change feed (the feed is what pushes
// the live reads); nothing rebuilds a deck. Growth bound: the tools refuse a
// write past DECKS_MAX decks, NODES_PER_DECK_MAX nodes, CARDS_PER_DECK_MAX
// cards and PLACEMENTS_PER_DECK_MAX placements per deck.
//
// Deleting a deck's node or card cascades to what hangs off it: its child
// nodes' placements, its placements, and a card's memory rows (memory).

const decks = defineEntity(decksEntityRef, {
  primaryKey: "id",
  columns: {
    pickedNodeIds: { default: [] },
    filledFields: { default: [] },
    roundSize: { default: 10 },
    lastMode: { default: "mix" },
    createdAt: { default: defaultNow() },
  },
  // A deck is addressed by its name too (the tools take an id or a name).
  indexes: (t) => [uniqueIndex("flashcards_decks_name_idx").on(t.name)],
});
export const _flashcardsDecks = decks.table;

const nodes = defineEntity(nodesEntityRef, {
  primaryKey: "id",
  columns: {
    deckId: {
      references: { column: () => _flashcardsDecks.id, onDelete: "cascade" },
    },
    // Deleting a node is refused while it has children (the tools), so this
    // cascade only meets a deck's whole tree going with its deck.
    parentId: {
      references: {
        column: (): AnyPgColumn => _flashcardsNodes.id,
        onDelete: "cascade",
      },
    },
  },
  indexes: (t) => [
    index("flashcards_nodes_deck_idx").on(t.deckId, t.rank),
    index("flashcards_nodes_parent_idx").on(t.parentId),
  ],
});
export const _flashcardsNodes = nodes.table;

const cards = defineEntity(cardsEntityRef, {
  primaryKey: "id",
  columns: {
    deckId: {
      references: { column: () => _flashcardsDecks.id, onDelete: "cascade" },
    },
    origin: { default: "authored" },
    createdAt: { default: defaultNow() },
  },
  indexes: (t) => [
    index("flashcards_cards_deck_idx").on(t.deckId, t.createdAt),
  ],
});
export const _flashcardsCards = cards.table;

const placements = defineEntity(placementsEntityRef, {
  primaryKey: ["cardId", "nodeId"],
  columns: {
    cardId: {
      references: { column: () => _flashcardsCards.id, onDelete: "cascade" },
    },
    nodeId: {
      references: { column: () => _flashcardsNodes.id, onDelete: "cascade" },
    },
    deckId: {
      references: { column: () => _flashcardsDecks.id, onDelete: "cascade" },
    },
  },
  indexes: (t) => [
    index("flashcards_placements_deck_idx").on(t.deckId, t.rank),
    index("flashcards_placements_node_idx").on(t.nodeId, t.rank),
  ],
});
export const _flashcardsPlacements = placements.table;
