import { z } from "zod";
import { CardJsonSchema } from "./card-json";
import { DeckFieldsSchema } from "./fields";
import { cardIdKind, nodeIdKind } from "./id-kinds";

/** The `history/engine` source a deck's versions are recorded under (entity id: the deck id). */
export const DECK_HISTORY_SOURCE = "flashcards-deck";

/**
 * A deck's content at one version: its name, its tree, its cards' authored
 * payloads and where they sit. Not in it: what the user chose to study (the
 * deck's settings) and what the server derives from a payload (rendered again
 * on restore when a payload changed) — so a version stays the size of the
 * authored text, not of its SVGs.
 */
export const DeckSnapshotSchema = z.object({
  name: z.string(),
  fields: DeckFieldsSchema,
  nodes: z.array(
    z.object({
      id: nodeIdKind.schema,
      parentId: nodeIdKind.schema.nullable(),
      title: z.string(),
      rank: z.string(),
      example: z.string().nullable(),
      notes: z.string().nullable(),
    }),
  ),
  cards: z.array(
    z.object({
      id: cardIdKind.schema,
      payload: CardJsonSchema,
      origin: z.enum(["authored", "generated"]),
    }),
  ),
  placements: z.array(
    z.object({
      cardId: cardIdKind.schema,
      nodeId: nodeIdKind.schema,
      rank: z.string(),
    }),
  ),
});
export type DeckSnapshot = z.infer<typeof DeckSnapshotSchema>;
