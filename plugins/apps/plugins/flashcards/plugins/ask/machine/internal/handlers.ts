import { and, asc, eq, gte } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { _flashcardsCards } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  roundIdKind,
  roundState,
  type RoundId,
} from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import {
  _flashcardsRounds,
  loadRoundView,
} from "@plugins/apps/plugins/flashcards/plugins/memory/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import {
  ASK_QUESTIONS_PER_THREAD,
  ASK_THREADS_PER_CARD,
  askCardEndpoint,
  askMessageIdKind,
  lastAnswerOf,
  retryReplyEndpoint,
  rewindThreadEndpoint,
  type AskMessageId,
} from "../../core";
import { askReplyJob } from "./job";
import { _flashcardsAskMessages as m } from "../../server";

/**
 * A question about the card at the round's turn `seq`, in one transaction
 * holding the round's row — the lock the answer endpoint takes, so the turn
 * cannot end meanwhile and two asks cannot both pass the busy check — and the
 * card's (its thread cap is per card): the turn is checked against the
 * round's queue replayed from its answers, the question is stored with how
 * the card was last answered and a pending reply, and the reply's job is
 * enqueued in the same transaction (a pending reply always has its job).
 */
export const handleAskCard = implementMachine(
  askCardEndpoint,
  async ({ params, body }) => {
    const roundId = roundIdKind.parse(params.roundId);
    return db.transaction(async (tx) => {
      const [round] = await tx
        .select({ deckId: _flashcardsRounds.deckId })
        .from(_flashcardsRounds)
        .where(eq(_flashcardsRounds.id, roundId))
        .for("update");
      if (round === undefined) throw new HttpError(404, `No round ${roundId}`);
      const turn = await currentTurn(tx, roundId, body.seq, body.cardId);
      if (turn === null) return { kind: "over" as const };
      const { view, state } = turn;
      const [card] = await tx
        .select({ id: _flashcardsCards.id })
        .from(_flashcardsCards)
        .where(eq(_flashcardsCards.id, body.cardId))
        .for("update");
      if (card === undefined) return { kind: "over" as const };

      const thread = await threadOf(tx, roundId, body.seq, body.cardId);
      if (thread.some((r) => r.state === "pending"))
        return { kind: "busy" as const };
      if (
        thread.filter((r) => r.role === "user").length >=
        ASK_QUESTIONS_PER_THREAD
      )
        return { kind: "full" as const };
      if (thread.length === 0) await dropOldestThreads(tx, body.cardId);

      const pos = (thread.at(-1)?.pos ?? -1) + 1;
      const now = Date.now();
      const replyId = askMessageIdKind.mint();
      const common = {
        deckId: round.deckId,
        cardId: body.cardId,
        roundId,
        turn: body.seq,
      };
      await tx.insert(m).values([
        {
          ...common,
          id: askMessageIdKind.mint(),
          pos,
          role: "user",
          state: "done",
          text: body.question,
          reply: null,
          lastAnswer: lastAnswerOf({
            missedThisRound: state.missed.has(body.cardId),
            memory:
              view.memory.find((m) => m.cardId === body.cardId)?.memory ?? null,
          }),
          createdAt: new Date(now),
        },
        {
          ...common,
          id: replyId,
          pos: pos + 1,
          role: "agent",
          state: "pending",
          text: null,
          reply: null,
          lastAnswer: null,
          createdAt: new Date(now + 1),
        },
      ]);
      await askReplyJob.enqueue({ messageId: replyId }, { tx });
      return { kind: "asked" as const };
    });
  },
);

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The round's view and replayed state when the card is still the head of
 * its queue at answer seq `seq` (its turn is on screen), else null (the card
 * was answered, or the round finished — a stale tab). The caller holds the
 * round's row lock.
 */
async function currentTurn(
  tx: Tx,
  roundId: RoundId,
  seq: number,
  cardId: typeof m.$inferSelect.cardId,
) {
  const view = await loadRoundView(tx, roundId);
  const gone = new Set(view.goneCardIds);
  const state = roundState(view.round, view.answers, (id) => !gone.has(id));
  if (
    view.round.finishedAt !== null ||
    state.nextSeq !== seq ||
    state.queue[0] !== cardId
  )
    return null;
  return { view, state };
}

/** One thread's messages, in order. */
function threadOf(
  tx: Tx,
  roundId: RoundId,
  turn: number,
  cardId: typeof m.$inferSelect.cardId,
) {
  return tx
    .select({ role: m.role, state: m.state, pos: m.pos })
    .from(m)
    .where(and(eq(m.roundId, roundId), eq(m.turn, turn), eq(m.cardId, cardId)))
    .orderBy(asc(m.pos));
}

/** A new thread on a card holding `ASK_THREADS_PER_CARD` already: the oldest go. */
async function dropOldestThreads(tx: Tx, cardId: typeof m.$inferSelect.cardId) {
  const threads = await tx
    .selectDistinct({
      roundId: m.roundId,
      turn: m.turn,
      createdAt: m.createdAt,
    })
    .from(m)
    .where(and(eq(m.cardId, cardId), eq(m.pos, 0)))
    .orderBy(asc(m.createdAt));
  const drop = threads.slice(
    0,
    Math.max(0, threads.length - ASK_THREADS_PER_CARD + 1),
  );
  for (const t of drop)
    await tx
      .delete(m)
      .where(
        and(eq(m.cardId, cardId), eq(m.roundId, t.roundId), eq(m.turn, t.turn)),
      );
}

/**
 * A failed reply written again, under its round's row lock like an ask (so
 * its thread never has two replies pending), its job enqueued in the same
 * transaction.
 */
export const handleRetryReply = implementMachine(
  retryReplyEndpoint,
  async ({ params }) => {
    const id: AskMessageId = askMessageIdKind.parse(params.messageId);
    return db.transaction(async (tx) => {
      const [msg] = await tx
        .select({
          roundId: m.roundId,
          turn: m.turn,
          cardId: m.cardId,
          role: m.role,
          state: m.state,
        })
        .from(m)
        .where(eq(m.id, id));
      if (msg === undefined || msg.role !== "agent")
        return { kind: "not-failed" as const };
      await tx
        .select({ id: _flashcardsRounds.id })
        .from(_flashcardsRounds)
        .where(eq(_flashcardsRounds.id, msg.roundId))
        .for("update");
      const thread = await threadOf(tx, msg.roundId, msg.turn, msg.cardId);
      if (thread.some((r) => r.state === "pending"))
        return { kind: "busy" as const };
      const updated = await tx
        .update(m)
        .set({ state: "pending", text: null })
        .where(and(eq(m.id, id), eq(m.state, "failed")))
        .returning({ id: m.id });
      if (updated.length === 0) return { kind: "not-failed" as const };
      await askReplyJob.enqueue({ messageId: id }, { tx });
      return { kind: "started" as const };
    });
  },
);

/**
 * The thread rewound to a question of the turn on screen: under its round's
 * row lock (so the turn cannot end, nor a question be asked, meanwhile), the
 * question and every message after it in its thread are deleted. A reply of
 * theirs still being written finds its row gone and writes nothing.
 */
export const handleRewindThread = implementMachine(
  rewindThreadEndpoint,
  async ({ params }) => {
    const id: AskMessageId = askMessageIdKind.parse(params.messageId);
    return db.transaction(async (tx) => {
      const [msg] = await tx
        .select({
          roundId: m.roundId,
          turn: m.turn,
          cardId: m.cardId,
          role: m.role,
        })
        .from(m)
        .where(eq(m.id, id));
      if (msg === undefined || msg.role !== "user")
        return { kind: "over" as const };
      const [round] = await tx
        .select({ id: _flashcardsRounds.id })
        .from(_flashcardsRounds)
        .where(eq(_flashcardsRounds.id, msg.roundId))
        .for("update");
      if (round === undefined)
        throw new HttpError(404, `No round ${msg.roundId}`);
      if ((await currentTurn(tx, msg.roundId, msg.turn, msg.cardId)) === null)
        return { kind: "over" as const };
      // Read again under the lock: the question may have gone meanwhile.
      const [question] = await tx
        .select({ pos: m.pos })
        .from(m)
        .where(eq(m.id, id));
      if (question === undefined) return { kind: "over" as const };
      await tx
        .delete(m)
        .where(
          and(
            eq(m.roundId, msg.roundId),
            eq(m.turn, msg.turn),
            eq(m.cardId, msg.cardId),
            gte(m.pos, question.pos),
          ),
        );
      return { kind: "rewound" as const };
    });
  },
);
