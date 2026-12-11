import { defineIdKind, type IdOf } from "@plugins/ids/core";

/** A round (`flashcards_rounds.id`): a queue of cards asked in one sitting. */
export const roundIdKind = defineIdKind({ prefix: "fcround", label: "Round" });
export type RoundId = IdOf<typeof roundIdKind>;
