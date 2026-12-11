import type { CardId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { mulberry32 } from "@plugins/packages/plugins/seeded-random/core";
import type { Answer } from "./scheduler";

/** A missed card comes back after this many other cards at least … */
export const REASK_MIN_GAP = 2;
/** … and at most this many (fewer when fewer are left). */
export const REASK_MAX_GAP = 4;

/** One logged answer of a round (`flashcards_answers`), as the queue reads it. */
export interface LoggedAnswer {
  /** 0, 1, 2 … in the order given. */
  readonly seq: number;
  readonly cardId: CardId;
  readonly answer: Answer;
}

/** How a card of the round went: its first answer, or still unasked. */
export type CardOutcome = "unasked" | "right" | "far" | "missed";

export interface RoundState {
  /** The cards still to ask, in order: the head is asked next. Empty when the round is done. */
  readonly queue: readonly CardId[];
  /** The `seq` the next answer takes. */
  readonly nextSeq: number;
  readonly done: boolean;
  /** Every card of the round (in its order) and how its first answer went. */
  readonly outcomes: ReadonlyMap<CardId, CardOutcome>;
  /** The cards answered wrong at least once in this round. */
  readonly missed: ReadonlySet<CardId>;
}

/** Where a card answered wrong at `seq` goes back: 2 to 4 cards later, from the round's seed. */
export function reaskGap(seed: number, seq: number): number {
  const random = mulberry32((seed ^ Math.imul(seq + 1, 0x9e3779b1)) >>> 0);
  return (
    REASK_MIN_GAP + Math.floor(random() * (REASK_MAX_GAP - REASK_MIN_GAP + 1))
  );
}

/**
 * The round's state, derived from what the server stores — its items, its
 * seed and its answers — and nothing else, so a reload resumes the round
 * exactly. The queue starts as the items; each answer takes the head off,
 * and a wrong one puts it back `reaskGap(seed, seq)` cards later (at the end
 * when fewer are left), so it stays in the round until answered right.
 *
 * `exists` says which cards are still in the deck: a card deleted while the
 * round runs is dropped from the queue where it would have been asked (its
 * past answers still replay), so the order of the others does not move.
 * Throws when an answer is not for the card at the head: the log is not this
 * round's.
 */
export function roundState(
  round: { readonly items: readonly CardId[]; readonly seed: number },
  answers: readonly LoggedAnswer[],
  exists: (cardId: CardId) => boolean = () => true,
): RoundState {
  const queue = [...round.items];
  const outcomes = new Map<CardId, CardOutcome>(
    round.items.map((id) => [id, "unasked"]),
  );
  if (outcomes.size !== round.items.length)
    throw new Error("flashcards round: a card is listed twice in its items");
  const missed = new Set<CardId>();
  const sorted = [...answers].sort((a, b) => a.seq - b.seq);
  let nextSeq = 0;
  for (const a of sorted) {
    if (a.seq < nextSeq)
      throw new Error(`flashcards round: two answers at seq ${a.seq}`);
    while (queue.length > 0 && queue[0] !== a.cardId && !exists(queue[0]!))
      queue.shift();
    if (queue[0] !== a.cardId)
      throw new Error(
        `flashcards round: answer ${a.seq} is for ${a.cardId}, but ${queue[0] ?? "no card"} was asked`,
      );
    queue.shift();
    if (outcomes.get(a.cardId) === "unasked")
      outcomes.set(a.cardId, a.answer === "wrong" ? "missed" : a.answer);
    if (a.answer === "wrong") {
      missed.add(a.cardId);
      queue.splice(
        Math.min(reaskGap(round.seed, a.seq), queue.length),
        0,
        a.cardId,
      );
    }
    nextSeq = a.seq + 1;
  }
  const left = queue.filter(exists);
  return {
    queue: left,
    nextSeq,
    done: left.length === 0,
    outcomes,
    missed,
  };
}
