import { z } from "zod";
import { nullable, type FieldsRecord } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { rankField } from "@plugins/fields/plugins/rank/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { idKindField } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import {
  cappedList,
  cappedRecord,
} from "@plugins/packages/plugins/list-bound/core";
import { cardIdKind, deckIdKind, nodeIdKind } from "./id-kinds";

/** The most decks one instance holds (the decks set is read whole). */
export const DECKS_MAX = 100;
/** The most nodes one deck's tree holds (read whole per deck). */
export const NODES_PER_DECK_MAX = 2000;
/** The most cards one deck holds. */
export const CARDS_PER_DECK_MAX = 10000;
/** The most placements (card in a node) one deck holds (read whole per deck). */
export const PLACEMENTS_PER_DECK_MAX = 20000;
/** The most cards one round asks (a deck's round size is at most this). */
export const ROUND_SIZE_MAX = 200;
/** The most faces a card kind declares. */
export const FACES_MAX = 8;

/** Which cards a round is built from: never seen, ready to rehearse, or both. */
export const ROUND_MODES = ["new", "mix", "rehearse"] as const;
export type RoundMode = (typeof ROUND_MODES)[number];

/** Where a card came from: written by a person or an agent, or generated for a lesson. */
export const CARD_ORIGINS = ["authored", "generated"] as const;
export type CardOrigin = (typeof CARD_ORIGINS)[number];

const FaceIdsSchema = cappedList(z.string().min(1), { max: FACES_MAX });

/**
 * A card's kind-specific JSON: its authored `payload` (checked by its kind's
 * schema on every write) and its `derived` data (what the kind computes from
 * the payload on the server when the card is written — Toki Pona's sitelen
 * sitelen SVG). Stored as a plain object; only the kind reads inside it.
 */
/** The most top-level keys a card's payload or derived object holds. */
export const CARD_JSON_KEYS_MAX = 32;
export const CardJsonSchema = cappedRecord(z.unknown(), {
  max: CARD_JSON_KEYS_MAX,
});
export type CardJson = z.infer<typeof CardJsonSchema>;

/**
 * One deck (`flashcards_decks`). `kind` is the card kind every card of the
 * deck is (a `Flashcards.CardKind` id). The rest is what the user last chose
 * to study, kept with the deck: the picked nodes, the faces shown and
 * recalled (the deck's current direction), the round size and mode.
 */
export const deckFields = {
  id: idKindField(deckIdKind),
  name: textField({ label: "Name", primary: true }),
  kind: textField({ label: "Card kind" }),
  pickedNodeIds: jsonField({
    label: "Picked sections",
    schema: cappedList(nodeIdKind.schema, { max: NODES_PER_DECK_MAX }),
  }),
  showFaces: jsonField({ label: "Shown faces", schema: FaceIdsSchema }),
  recallFaces: jsonField({ label: "Recalled faces", schema: FaceIdsSchema }),
  roundSize: intField({ label: "Round size" }),
  lastMode: enumTextField(ROUND_MODES, { label: "Mode" }),
  createdAt: dateField({ label: "Created" }),
} satisfies FieldsRecord;

/**
 * One node of a deck's topic tree (`flashcards_nodes`): a group, a lesson, a
 * topic. `parentId` null at the root; `rank` orders siblings. A lesson's
 * `notes` say the grammar it teaches (read by the sentence generator) and
 * `example` is a line shown under its title.
 */
export const nodeFields = {
  id: idKindField(nodeIdKind),
  deckId: idKindField(deckIdKind, { label: "Deck" }),
  parentId: nullable(idKindField(nodeIdKind, { label: "Parent" })),
  title: textField({ label: "Title", primary: true }),
  rank: rankField(),
  example: nullable(textField({ label: "Example" })),
  notes: nullable(textField({ label: "Notes" })),
} satisfies FieldsRecord;

/**
 * One card (`flashcards_cards`). A card belongs to its deck and sits in one
 * or more of the deck's nodes (`flashcards_placements`): ONE card, one memory
 * per direction, however many sections hold it.
 */
export const cardFields = {
  id: idKindField(cardIdKind),
  deckId: idKindField(deckIdKind, { label: "Deck" }),
  payload: jsonField({ label: "Payload", schema: CardJsonSchema }),
  derived: nullable(jsonField({ label: "Derived", schema: CardJsonSchema })),
  origin: enumTextField(CARD_ORIGINS, { label: "Origin" }),
  createdAt: dateField({ label: "Created" }),
} satisfies FieldsRecord;

/**
 * A card in a node (`flashcards_placements`), at `rank` among that node's
 * cards. Keyed by (card, node): a card sits in a node at most once.
 * `deckId` is the card's (and the node's) deck, kept so a deck's placements
 * are read as one set.
 */
export const placementFields = {
  cardId: idKindField(cardIdKind, { label: "Card" }),
  nodeId: idKindField(nodeIdKind, { label: "Section" }),
  deckId: idKindField(deckIdKind, { label: "Deck" }),
  rank: rankField(),
} satisfies FieldsRecord;

export const decksEntityRef = entityRef("flashcards_decks", deckFields);
export const nodesEntityRef = entityRef("flashcards_nodes", nodeFields);
export const cardsEntityRef = entityRef("flashcards_cards", cardFields);
export const placementsEntityRef = entityRef(
  "flashcards_placements",
  placementFields,
);
