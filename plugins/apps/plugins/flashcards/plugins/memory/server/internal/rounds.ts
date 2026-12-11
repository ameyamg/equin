import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import {
  _flashcardsCards,
  _flashcardsDecks,
  _flashcardsNodes,
  _flashcardsPlacements,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  directionKey,
  type CardId,
  type DeckId,
  type RoundMode,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  ANSWERS_PER_ROUND_MAX,
  buildRound,
  deckOrder,
  nextMemory,
  roundIdKind,
  roundState,
  type AnswerBefore,
  type LoggedAnswer,
  type Memory,
  type RoundId,
} from "../../core";
import {
  _flashcardsAnswers,
  _flashcardsMemory,
  _flashcardsRounds,
} from "./tables";
import { memoryFromRow, memoryToRow } from "./memory-row";

/** The database the rounds run on: the app's `db`, or a suite's throwaway. */
export type Db = NodePgDatabase;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A 32-bit seed for a round's draw of new cards and its re-ask gaps. */
const newSeed = () => (Math.random() * 2 ** 32) | 0;

/** Memory rows of `cardIds` in `direction`, by card. */
async function memoryOf(
  tx: Tx,
  direction: string,
  cardIds: readonly CardId[],
): Promise<Map<CardId, Memory>> {
  if (cardIds.length === 0) return new Map();
  const rows = await tx
    .select()
    .from(_flashcardsMemory)
    .where(
      and(
        eq(_flashcardsMemory.direction, direction),
        inArray(_flashcardsMemory.cardId, [...cardIds]),
      ),
    );
  return new Map(rows.map((r) => [r.cardId, memoryFromRow(r)]));
}

export type StartRoundOutcome =
  { kind: "started"; roundId: RoundId } | { kind: "nothing-to-ask" };

/** `startRoundEndpoint`'s work, in one transaction holding the deck's row. */
export async function startRound(
  db: Db,
  deckId: DeckId,
  mode: RoundMode,
  size: number,
  now: Date = new Date(),
): Promise<StartRoundOutcome> {
  return db.transaction(async (tx) => {
    const [deck] = await tx
      .select({
        pickedNodeIds: _flashcardsDecks.pickedNodeIds,
        showFaces: _flashcardsDecks.showFaces,
        recallFaces: _flashcardsDecks.recallFaces,
      })
      .from(_flashcardsDecks)
      .where(eq(_flashcardsDecks.id, deckId))
      .for("update");
    if (deck === undefined) throw new HttpError(404, `No deck ${deckId}`);
    const direction = directionKey({
      show: deck.showFaces,
      recall: deck.recallFaces,
    });
    const [nodes, placements, [last]] = await Promise.all([
      tx
        .select({
          id: _flashcardsNodes.id,
          parentId: _flashcardsNodes.parentId,
          rank: _flashcardsNodes.rank,
        })
        .from(_flashcardsNodes)
        .where(eq(_flashcardsNodes.deckId, deckId)),
      tx
        .select({
          cardId: _flashcardsPlacements.cardId,
          nodeId: _flashcardsPlacements.nodeId,
          rank: _flashcardsPlacements.rank,
        })
        .from(_flashcardsPlacements)
        .where(eq(_flashcardsPlacements.deckId, deckId)),
      tx
        .select({ id: _flashcardsRounds.id })
        .from(_flashcardsRounds)
        .where(eq(_flashcardsRounds.deckId, deckId))
        .orderBy(desc(_flashcardsRounds.startedAt))
        .limit(1),
    ]);
    const cards = deckOrder(nodes, placements, new Set(deck.pickedNodeIds));
    const seed = newSeed();
    const items = buildRound({
      mode,
      size,
      cards,
      memory: await memoryOf(tx, direction, cards),
      lastRoundId: last?.id ?? null,
      now,
      seed,
    });
    if (items.length === 0) return { kind: "nothing-to-ask" as const };

    const roundId = roundIdKind.mint();
    await tx.insert(_flashcardsRounds).values({
      id: roundId,
      deckId,
      mode,
      showFaces: deck.showFaces,
      recallFaces: deck.recallFaces,
      direction,
      seed,
      items,
      startedAt: now,
    });
    await tx
      .update(_flashcardsDecks)
      .set({ lastMode: mode, roundSize: size })
      .where(eq(_flashcardsDecks.id, deckId));
    return { kind: "started" as const, roundId };
  });
}

export type AnswerOutcome =
  | { kind: "recorded"; done: boolean }
  | { kind: "out-of-turn" }
  | { kind: "not-changeable" }
  | { kind: "finished" };

/** Which of `cardIds` are still cards. */
async function existing(tx: Tx, cardIds: readonly CardId[]) {
  if (cardIds.length === 0) return new Set<CardId>();
  const rows = await tx
    .select({ id: _flashcardsCards.id })
    .from(_flashcardsCards)
    .where(inArray(_flashcardsCards.id, [...cardIds]));
  return new Set(rows.map((r) => r.id));
}

/**
 * `answerCardEndpoint`'s work, in one transaction holding the round's row:
 * the queue is replayed from the logged answers (`roundState`); an answer
 * must be for its head at its `seq`, a change (`amends`) for a cleared
 * card's answer as it stands. Then it is logged with the memory the card had
 * before (a change: the one before the answer it replaces). Only a card's
 * rating answer (`RoundState.ratedBy`: its first in the round, or a change of
 * that one) moves its memory (`nextMemory`, a change from the memory before
 * it); the answers after a miss only drive the queue. An emptied queue
 * finishes the round.
 */
export async function answerCard(
  db: Db,
  roundId: RoundId,
  input: LoggedAnswer,
  now: Date = new Date(),
): Promise<AnswerOutcome> {
  return db.transaction(async (tx) => {
    const [round] = await tx
      .select()
      .from(_flashcardsRounds)
      .where(eq(_flashcardsRounds.id, roundId))
      .for("update");
    if (round === undefined) throw new HttpError(404, `No round ${roundId}`);
    if (round.finishedAt !== null) return { kind: "finished" as const };
    const answers = await tx
      .select({
        seq: _flashcardsAnswers.seq,
        cardId: _flashcardsAnswers.cardId,
        answer: _flashcardsAnswers.answer,
        amends: _flashcardsAnswers.amends,
        before: _flashcardsAnswers.before,
      })
      .from(_flashcardsAnswers)
      .where(eq(_flashcardsAnswers.roundId, roundId));
    const alive = await existing(tx, round.items);
    const state = roundState(round, answers, (id) => alive.has(id));
    if (state.nextSeq !== input.seq) return { kind: "out-of-turn" as const };
    if (input.amends === null) {
      if (state.queue[0] !== input.cardId)
        return { kind: "out-of-turn" as const };
    } else if (
      !state.cleared.some(
        (c) => c.seq === input.amends && c.cardId === input.cardId,
      )
    )
      return { kind: "out-of-turn" as const };
    if (answers.length >= ANSWERS_PER_ROUND_MAX)
      throw new HttpError(
        409,
        `round ${roundId} holds ${ANSWERS_PER_ROUND_MAX} answers, the most a round logs: start another`,
      );

    const current =
      (await memoryOf(tx, round.direction, [input.cardId])).get(input.cardId) ??
      null;
    // Whether this answer rates the card: its first in the round, or a
    // change of the answer that did.
    const rates =
      input.amends === null
        ? state.outcomes.get(input.cardId) === "unasked"
        : state.ratedBy.get(input.cardId) === input.amends;
    let before: AnswerBefore;
    if (input.amends === null) before = { memory: current };
    else {
      const replaced = answers.find((a) => a.seq === input.amends);
      if (replaced === undefined)
        throw new Error(`round ${roundId}: no answer at ${input.amends}`);
      if (replaced.before === null) return { kind: "not-changeable" as const };
      before = replaced.before;
    }
    await tx.insert(_flashcardsAnswers).values({
      roundId,
      seq: input.seq,
      cardId: input.cardId,
      direction: round.direction,
      answer: input.answer,
      amends: input.amends,
      before,
      at: now,
    });
    if (rates) {
      // A change starts from the memory the card had before the answer it
      // replaces.
      const next = memoryToRow(
        nextMemory(before.memory, { answer: input.answer, roundId, at: now }),
      );
      await tx
        .insert(_flashcardsMemory)
        .values({
          cardId: input.cardId,
          direction: round.direction,
          deckId: round.deckId,
          ...next,
        })
        .onConflictDoUpdate({
          target: [_flashcardsMemory.cardId, _flashcardsMemory.direction],
          set: next,
        });
    }
    const after = roundState(round, [...answers, input], (id) => alive.has(id));
    if (after.done)
      await tx
        .update(_flashcardsRounds)
        .set({ finishedAt: now })
        .where(eq(_flashcardsRounds.id, roundId));
    return { kind: "recorded" as const, done: after.done };
  });
}

/** `finishRoundEndpoint`'s work: a running round stops here; a finished one is left as it is. */
export async function finishRound(
  db: Db,
  roundId: RoundId,
  now: Date = new Date(),
): Promise<void> {
  const [round] = await db
    .select({ finishedAt: _flashcardsRounds.finishedAt })
    .from(_flashcardsRounds)
    .where(eq(_flashcardsRounds.id, roundId));
  if (round === undefined) throw new HttpError(404, `No round ${roundId}`);
  await db
    .update(_flashcardsRounds)
    .set({ finishedAt: now })
    .where(
      and(
        eq(_flashcardsRounds.id, roundId),
        isNull(_flashcardsRounds.finishedAt),
      ),
    );
}
