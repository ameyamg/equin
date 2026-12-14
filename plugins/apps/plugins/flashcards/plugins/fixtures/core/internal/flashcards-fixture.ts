import type {
  DeckDocument,
  DeckFields,
  RoundMode,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import type { Answer } from "@plugins/apps/plugins/flashcards/plugins/memory/core";

/**
 * A round played on a fixture deck, as a person plays it: started on the
 * deck's picked sections in `mode`, at most `size` cards, each card at the
 * head of the queue answered with the next of `answers` (cycled) — a
 * "wrong" puts the card back a few cards later, as in the app — until the
 * queue is empty.
 */
export interface FlashcardsFixtureRound {
  readonly mode: RoundMode;
  readonly size: number;
  readonly answers: readonly [Answer, ...Answer[]];
}

/** One deck: its content, and what the user did with it. */
export interface FlashcardsFixtureDeck {
  /** The deck's name (unique). */
  readonly name: string;
  /**
   * The deck's fields (a template's, e.g. `TOKI_PONA_DECK`). A field made on
   * the computer is left unfilled where the host has no computer (Toki
   * Pona's sitelen sitelen picture on the website's demo).
   */
  readonly fields: DeckFields;
  /** The sections in order, each with its cards' payloads. */
  readonly document: DeckDocument;
  /**
   * The sections a round draws from, by top-level section title, saved on
   * the deck as the selector saves them. Absent: what the import picks (the
   * first section with cards).
   */
  readonly picked?: readonly string[];
  /** Rounds played on it, in order, after it is written (and picked). */
  readonly rounds?: readonly FlashcardsFixtureRound[];
}

/** Decks for a demo or a test, written in order (the first is the oldest). */
export interface FlashcardsFixture {
  readonly decks: readonly FlashcardsFixtureDeck[];
}
