import type { FieldsRecord } from "@plugins/fields/core";
import { nullable } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import {
  cardIdKind,
  deckIdKind,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { roundIdKind } from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { idKindField } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { askMessageIdKind } from "./id-kinds";
import { LastAnswerSchema } from "./last-answer";
import { AskReplySchema } from "./reply";

/** Who wrote a message: the user's question, or the agent's reply. */
export const ASK_ROLES = ["user", "agent"] as const;
export type AskRole = (typeof ASK_ROLES)[number];

/** A reply being written, written, or failed (its `text` says why). A question is always `done`. */
export const ASK_STATES = ["pending", "done", "failed"] as const;
export type AskState = (typeof ASK_STATES)[number];

/**
 * How long one thread may grow: past this many questions its field closes
 * ("answer the card to start a new one"). The agent is given the last
 * `ASK_CONTEXT_EXCHANGES` of them.
 */
export const ASK_QUESTIONS_PER_THREAD = 20;
/** How many of a thread's last exchanges the agent sees with a new question. */
export const ASK_CONTEXT_EXCHANGES = 8;
/** How many threads a card keeps: a new one past it drops the oldest. */
export const ASK_THREADS_PER_CARD = 10;
/** So a card holds at most this many messages (a question and its reply per exchange). */
export const ASK_MESSAGES_PER_CARD_MAX =
  ASK_THREADS_PER_CARD * ASK_QUESTIONS_PER_THREAD * 2;

/**
 * One message of a card's ask thread (`flashcards_ask_messages`). A thread
 * is the card's turn in a round — (`roundId`, `turn`: the round's answer
 * seq the card was asked at) — so answering the card ends it, and the
 * card's next turn starts a new one. `pos` orders a thread's messages.
 */
export const askMessageFields = {
  id: idKindField(askMessageIdKind),
  deckId: idKindField(deckIdKind, { label: "Deck" }),
  cardId: idKindField(cardIdKind, { label: "Card" }),
  roundId: idKindField(roundIdKind, { label: "Round" }),
  turn: intField({ label: "Turn" }),
  pos: intField({ label: "Position" }),
  role: enumTextField(ASK_ROLES, { label: "Role" }),
  state: enumTextField(ASK_STATES, { label: "State" }),
  /** The question; a failed reply's reason; null for a reply being or written. */
  text: nullable(textField({ label: "Text", primary: true })),
  reply: nullable(jsonField({ label: "Reply", schema: AskReplySchema })),
  /**
   * A question's: how the user had last answered the card when it was asked
   * (what the agent is told, even when the reply is written later or
   * retried after the card was answered). Null on a reply.
   */
  lastAnswer: nullable(
    jsonField({ label: "Last answer", schema: LastAnswerSchema }),
  ),
  createdAt: dateField({ label: "Asked" }),
} satisfies FieldsRecord;

export const askMessagesEntityRef = entityRef(
  "flashcards_ask_messages",
  askMessageFields,
);
