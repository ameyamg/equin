import type { FieldsRecord } from "@plugins/fields/core";
import { nullable } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import {
  deckIdKind,
  nodeIdKind,
  NODES_PER_DECK_MAX,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { idKindField } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";

/** How many cards one press asks for. */
export const GENERATE_COUNT = 10;

/** A lesson's last generation: writing, written, or failed (with why). */
export const GENERATION_STATES = ["running", "done", "failed"] as const;
export type GenerationState = (typeof GENERATION_STATES)[number];

/** At most one row per section, so a deck holds at most this many. */
export const GENERATIONS_PER_DECK_MAX = NODES_PER_DECK_MAX;

/**
 * A lesson's last generation (`flashcards_generations`), one row per lesson:
 * replaced by the next press. `added` and `refused` count the cards written
 * and the ones the kind (or the deck) refused; `message` says why it failed.
 */
export const generationFields = {
  nodeId: idKindField(nodeIdKind, { label: "Lesson" }),
  deckId: idKindField(deckIdKind, { label: "Deck" }),
  state: enumTextField(GENERATION_STATES, { label: "State" }),
  added: intField({ label: "Added" }),
  refused: intField({ label: "Refused" }),
  message: nullable(textField({ label: "Message" })),
  updatedAt: dateField({ label: "Updated" }),
} satisfies FieldsRecord;

export const generationsEntityRef = entityRef(
  "flashcards_generations",
  generationFields,
);
