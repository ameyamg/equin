import { z } from "zod";
import {
  cardIdKind,
  ROUND_MODES,
  ROUND_SIZE_MAX,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { roundIdKind } from "./id-kinds";
import { ANSWERS } from "./scheduler";

/**
 * Start a round on a deck: its picked sections, in its current direction,
 * built by `buildRound` for `mode`, at most `size` cards. The deck's round
 * still running is finished first; `mode` and `size` become the deck's last
 * mode and round size. `nothing-to-ask` when the mode finds no card (no
 * section picked, nothing new, nothing ready) — nothing is written then.
 */
export const startRoundEndpoint = defineEndpoint({
  route: "POST /api/flashcards/decks/:deckId/rounds",
  body: z.object({
    mode: z.enum(ROUND_MODES),
    size: z.number().int().min(1).max(ROUND_SIZE_MAX),
  }),
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("started"), roundId: roundIdKind.schema }),
    z.object({ kind: z.literal("nothing-to-ask") }),
  ]),
});

/**
 * Answer the card at the head of the round's queue. `seq` and `cardId` say
 * which turn the answer is for: when the round has moved on (another tab
 * answered it, a repeated click) the answer is `out-of-turn` and not
 * written; on a finished round, `finished`. The card's memory in the round's
 * direction is updated in the same transaction; the answer that empties the
 * queue finishes the round (`done`).
 */
export const answerCardEndpoint = defineEndpoint({
  route: "POST /api/flashcards/rounds/:roundId/answers",
  body: z.object({
    seq: z.number().int().min(0),
    cardId: cardIdKind.schema,
    answer: z.enum(ANSWERS),
  }),
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("recorded"), done: z.boolean() }),
    z.object({ kind: z.literal("out-of-turn") }),
    z.object({ kind: z.literal("finished") }),
  ]),
});

/** Stop a round before its queue is empty (a finished one is left as it is). */
export const finishRoundEndpoint = defineEndpoint({
  route: "POST /api/flashcards/rounds/:roundId/finish",
});
