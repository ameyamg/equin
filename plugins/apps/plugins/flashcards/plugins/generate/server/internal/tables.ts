import { index } from "drizzle-orm/pg-core";
import {
  _flashcardsDecks,
  _flashcardsNodes,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  defaultNow,
  defineEntity,
} from "@plugins/infra/plugins/entities/server";
import { generationsEntityRef } from "../../core";

// Each lesson's last generation — what the "10 more" button shows. One row per
// lesson (keyed by it), replaced by the next press, so the table is bounded by
// the decks' sections; it goes with its section or deck. Kept in forks and the
// change feed (the feed pushes flashcards.generations); losing it loses only
// the last press's outcome.

const generations = defineEntity(generationsEntityRef, {
  primaryKey: "nodeId",
  columns: {
    nodeId: {
      references: { column: () => _flashcardsNodes.id, onDelete: "cascade" },
    },
    deckId: {
      references: { column: () => _flashcardsDecks.id, onDelete: "cascade" },
    },
    added: { default: 0 },
    refused: { default: 0 },
    updatedAt: { default: defaultNow() },
  },
  // When the row last moved: any change of what the press came to.
  updatedAt: {
    touchedBy: {
      nodeId: false,
      deckId: false,
      state: true,
      added: true,
      refused: true,
      message: true,
    },
  },
  indexes: (t) => [index("flashcards_generations_deck_idx").on(t.deckId)],
});
export const _flashcardsGenerations = generations.table;
