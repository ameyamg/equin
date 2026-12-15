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
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { cardIdKind, deckIdKind, nodeIdKind } from "./id-kinds";
import { CardJsonSchema, FACES_MAX } from "./card-json";
import { DeckFieldsSchema, FIELDS_MAX } from "./fields";

export {
  CARD_JSON_KEYS_MAX,
  CardJsonSchema,
  FACES_MAX,
  type CardJson,
} from "./card-json";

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

/** Which cards a round is built from: never seen, ready to rehearse, or both. */
export const ROUND_MODES = ["new", "mix", "rehearse"] as const;
export type RoundMode = (typeof ROUND_MODES)[number];

/**
 * The mode home's Play starts and the finish screen's Enter continues with:
 * ready cards, then new ones (Anki's Study Now). New cards and Rehearse are
 * one-off picks, never kept on the deck — a kept mode would make Play ask
 * nothing once the faces change (every card new in the new direction).
 */
export const DEFAULT_ROUND_MODE: RoundMode = "mix";

/** Where a card came from: written by a person or an agent, or generated for a lesson. */
export const CARD_ORIGINS = ["authored", "generated"] as const;
export type CardOrigin = (typeof CARD_ORIGINS)[number];

const FaceIdsSchema = cappedList(z.string().min(1), { max: FACES_MAX });

/**
 * One deck (`flashcards_decks`). `fields` are what its cards are (each
 * field of a field type, `DeckFieldsSchema`); `filledFields` the fields at
 * least one of its cards fills (kept by every write — the face pickers offer
 * only these). The rest is what the user last chose
 * to study, kept with the deck: the picked nodes, the faces shown and
 * recalled (the deck's current direction), the faces drawn on the answer,
 * the round size. Not the mode: Play is always Mix, and New cards / Rehearse
 * are one-off picks.
 */
export const deckFields = {
  id: idKindField(deckIdKind),
  name: textField({ label: "Name", primary: true }),
  fields: jsonField({ label: "Fields", schema: DeckFieldsSchema }),
  filledFields: jsonField({
    label: "Filled fields",
    schema: cappedList(z.string().min(1), { max: FIELDS_MAX }),
  }),
  pickedNodeIds: jsonField({
    label: "Picked sections",
    schema: cappedList(nodeIdKind.schema, { max: NODES_PER_DECK_MAX }),
  }),
  showFaces: jsonField({ label: "Shown faces", schema: FaceIdsSchema }),
  recallFaces: jsonField({ label: "Recalled faces", schema: FaceIdsSchema }),
  /** The faces drawn small under a revealed card's answer (its shown and asked faces aside); null until the user picks — then `answerFacesOf` reads the direction's faces. */
  answerFaces: nullable(
    jsonField({ label: "Faces on the answer", schema: FaceIdsSchema }),
  ),
  roundSize: intField({ label: "Round size" }),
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
