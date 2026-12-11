import { defineIdKind, type IdOf } from "@plugins/ids/core";

/** One message of a card's ask thread (`flashcards_ask_messages.id`): a question, or the agent's reply. */
export const askMessageIdKind = defineIdKind({
  prefix: "fcask",
  label: "Card question",
});
export type AskMessageId = IdOf<typeof askMessageIdKind>;
