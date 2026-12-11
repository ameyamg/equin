import { index } from "drizzle-orm/pg-core";
import {
  _flashcardsCards,
  _flashcardsDecks,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { _flashcardsRounds } from "@plugins/apps/plugins/flashcards/plugins/memory/server";
import {
  defaultNow,
  defineEntity,
} from "@plugins/infra/plugins/entities/server";
import { askMessagesEntityRef } from "../../core";

// The user's questions about a card and the agent's replies — what they
// asked cannot be rebuilt, so kept in forks, backups and the change feed
// (the feed pushes flashcards.ask-messages). Growth bound: written only when
// a person asks; a thread holds at most ASK_QUESTIONS_PER_THREAD questions
// and a card ASK_THREADS_PER_CARD threads (the oldest goes when a new one
// starts), so a card holds at most ASK_MESSAGES_PER_CARD_MAX messages. The
// messages go with their card, deck or round.

const askMessages = defineEntity(askMessagesEntityRef, {
  primaryKey: "id",
  columns: {
    deckId: {
      references: { column: () => _flashcardsDecks.id, onDelete: "cascade" },
    },
    cardId: {
      references: { column: () => _flashcardsCards.id, onDelete: "cascade" },
    },
    roundId: {
      references: { column: () => _flashcardsRounds.id, onDelete: "cascade" },
    },
    createdAt: { default: defaultNow() },
  },
  indexes: (t) => [
    index("flashcards_ask_messages_card_idx").on(t.cardId, t.createdAt),
    index("flashcards_ask_messages_thread_idx").on(t.roundId, t.turn),
  ],
});
export const _flashcardsAskMessages = askMessages.table;
