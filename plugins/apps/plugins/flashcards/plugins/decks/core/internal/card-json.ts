import { z } from "zod";
import { cappedRecord } from "@plugins/packages/plugins/list-bound/core";

/** The most faces one side of a direction holds. */
export const FACES_MAX = 8;

/**
 * A card's JSON: its authored `payload` (`{ fieldId: value }`, checked by
 * the deck's fields on every write) and its `derived` data (`{ fieldId:
 * value }` for the fields a server derive fills when the card is written —
 * Toki Pona's sitelen sitelen SVG). Stored as a plain object.
 */
/** The most top-level keys a card's payload or derived object holds. */
export const CARD_JSON_KEYS_MAX = 32;
export const CardJsonSchema = cappedRecord(z.unknown(), {
  max: CARD_JSON_KEYS_MAX,
});
export type CardJson = z.infer<typeof CardJsonSchema>;
