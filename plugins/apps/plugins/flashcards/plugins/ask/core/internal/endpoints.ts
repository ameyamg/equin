import { z } from "zod";
import { cardIdKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

/** The longest question one may type. */
export const QUESTION_MAX_CHARS = 1000;

/**
 * Ask about the card at a round's turn `seq`: the question is stored at
 * once and the agent's reply is written in the background (follow
 * `flashcardsAskMessages`). `busy`: the thread's last reply is still being
 * written. `full`: the thread holds `ASK_QUESTIONS_PER_THREAD` questions.
 * `over`: the card's turn is over (answered, or the round finished — a
 * stale tab): nothing is stored. Desktop-only (`needsMachine`): the reply is
 * a Claude call, which needs the computer — a host without it (the website's
 * demo) answers `unavailable`.
 */
export const askCardEndpoint = defineEndpoint({
  route: "POST /api/flashcards/rounds/:roundId/ask",
  needsMachine: { feature: "Asking about a card" },
  body: z.object({
    seq: z.number().int().min(0),
    cardId: cardIdKind.schema,
    question: z.string().trim().min(1).max(QUESTION_MAX_CHARS),
  }),
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("asked") }),
    z.object({ kind: z.literal("busy") }),
    z.object({ kind: z.literal("full") }),
    z.object({ kind: z.literal("over") }),
  ]),
});

/**
 * Write a failed reply again. `not-failed`: it is not (any more) a failed
 * reply. `busy`: another reply of its thread is being written.
 * Desktop-only, as asking is.
 */
export const retryReplyEndpoint = defineEndpoint({
  route: "POST /api/flashcards/ask/:messageId/retry",
  needsMachine: { feature: "Asking about a card" },
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("started") }),
    z.object({ kind: z.literal("not-failed") }),
    z.object({ kind: z.literal("busy") }),
  ]),
});

/**
 * Rewind the thread to question `messageId`: it and every message after it
 * in its thread are deleted (a reply still being written included — its job
 * then finds its row gone and writes nothing), so the question can be asked
 * again, edited. `over`: its card's turn is over (answered, or the round
 * finished — an earlier thread is never rewritten), or it is not a question
 * (any more). Desktop-only, as asking is: rewinding is the first half of
 * asking again.
 */
export const rewindThreadEndpoint = defineEndpoint({
  route: "POST /api/flashcards/ask/:messageId/rewind",
  needsMachine: { feature: "Asking about a card" },
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("rewound") }),
    z.object({ kind: z.literal("over") }),
  ]),
});
