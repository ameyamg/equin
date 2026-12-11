import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  _flashcardsCards,
  _flashcardsDecks,
  _flashcardsNodes,
  _flashcardsPlacements,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  deckIdKind,
  directionKey,
  type CardId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  flashcardsProgress,
  flashcardsRound,
  isKnown,
  roundIdKind,
  sectionProgress,
  type DeckProgress,
  type RoundView,
} from "../../core";
import {
  _flashcardsAnswers,
  _flashcardsMemory,
  _flashcardsRounds,
} from "./tables";

/** One round with its answers, and which of its cards are gone from the deck. */
export async function loadRoundView(rawId: string): Promise<RoundView> {
  const roundId = roundIdKind.parse(rawId);
  const [round] = await db
    .select()
    .from(_flashcardsRounds)
    .where(eq(_flashcardsRounds.id, roundId));
  if (round === undefined)
    throw new Error(`flashcards.round: no round ${roundId}`);
  const [answers, alive] = await Promise.all([
    db
      .select({
        seq: _flashcardsAnswers.seq,
        cardId: _flashcardsAnswers.cardId,
        answer: _flashcardsAnswers.answer,
        at: _flashcardsAnswers.at,
      })
      .from(_flashcardsAnswers)
      .where(eq(_flashcardsAnswers.roundId, roundId))
      .orderBy(asc(_flashcardsAnswers.seq)),
    round.items.length === 0
      ? Promise.resolve([] as { id: CardId }[])
      : db
          .select({ id: _flashcardsCards.id })
          .from(_flashcardsCards)
          .where(inArray(_flashcardsCards.id, round.items)),
  ]);
  const aliveIds = new Set(alive.map((r) => r.id));
  return {
    round: {
      id: round.id,
      deckId: round.deckId,
      mode: round.mode,
      show: round.showFaces,
      recall: round.recallFaces,
      seed: round.seed,
      items: round.items,
      startedAt: round.startedAt.getTime(),
      finishedAt: round.finishedAt?.getTime() ?? null,
    },
    answers: answers.map((a) => ({ ...a, at: a.at.getTime() })),
    goneCardIds: round.items.filter((id) => !aliveIds.has(id)),
  };
}

/** One deck's section bars in its current direction, and its running round. */
export async function loadDeckProgress(rawId: string): Promise<DeckProgress> {
  const deckId = deckIdKind.parse(rawId);
  const [deck] = await db
    .select({
      showFaces: _flashcardsDecks.showFaces,
      recallFaces: _flashcardsDecks.recallFaces,
    })
    .from(_flashcardsDecks)
    .where(eq(_flashcardsDecks.id, deckId));
  if (deck === undefined)
    throw new Error(`flashcards.progress: no deck ${deckId}`);
  const direction = directionKey({
    show: deck.showFaces,
    recall: deck.recallFaces,
  });
  const [nodes, placements, memory, [open]] = await Promise.all([
    db
      .select({ id: _flashcardsNodes.id, parentId: _flashcardsNodes.parentId })
      .from(_flashcardsNodes)
      .where(eq(_flashcardsNodes.deckId, deckId)),
    db
      .select({
        cardId: _flashcardsPlacements.cardId,
        nodeId: _flashcardsPlacements.nodeId,
      })
      .from(_flashcardsPlacements)
      .where(eq(_flashcardsPlacements.deckId, deckId)),
    db
      .select({
        cardId: _flashcardsMemory.cardId,
        step: _flashcardsMemory.step,
      })
      .from(_flashcardsMemory)
      .where(
        and(
          eq(_flashcardsMemory.deckId, deckId),
          eq(_flashcardsMemory.direction, direction),
        ),
      ),
    db
      .select({ id: _flashcardsRounds.id })
      .from(_flashcardsRounds)
      .where(
        and(
          eq(_flashcardsRounds.deckId, deckId),
          isNull(_flashcardsRounds.finishedAt),
        ),
      ),
  ]);
  const known = new Set(memory.filter((m) => isKnown(m)).map((m) => m.cardId));
  const { sections, deck: tally } = sectionProgress(nodes, placements, known);
  return {
    direction,
    sections: [...sections].map(([nodeId, t]) => ({ nodeId, ...t })),
    deck: tally,
    openRoundId: open?.id ?? null,
  };
}

export const roundServed = serveValue(flashcardsRound, {
  source: "db",
  reads: {
    tables: [_flashcardsRounds, _flashcardsAnswers, _flashcardsCards],
    reason:
      "a round's row, its answers, and which of its cards are still in the deck (a deleted card leaves the queue)",
  },
  loader: ({ roundId }) => loadRoundView(roundId),
});

export const progressServed = serveValue(flashcardsProgress, {
  source: "db",
  reads: {
    tables: [
      _flashcardsDecks,
      _flashcardsNodes,
      _flashcardsPlacements,
      _flashcardsMemory,
      _flashcardsRounds,
    ],
    reason:
      "a deck's direction, its tree and where its cards sit, what is known in that direction, and its running round",
  },
  loader: ({ deckId }) => loadDeckProgress(deckId),
});
