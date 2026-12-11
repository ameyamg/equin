import type {
  CardKind,
  DeckDocument,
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
   * The deck's card kind — its core (payload check, identity), never its
   * server half: nothing is derived (Toki Pona's cards get no sitelen
   * sitelen picture).
   */
  readonly kind: CardKind;
  /** The sections in order, each with its cards' payloads. */
  readonly document: DeckDocument;
  /** Rounds played on it, in order, after it is written. */
  readonly rounds?: readonly FlashcardsFixtureRound[];
}

/** Decks for a demo or a test, written in order (the first is the oldest). */
export interface FlashcardsFixture {
  readonly decks: readonly FlashcardsFixtureDeck[];
}
