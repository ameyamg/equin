import { z } from "zod";
import { nodeIdKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { NODES_PER_DECK_MAX } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { presetIdKind } from "./id-kinds";
import { PRESET_NAME_MAX } from "./live";

/**
 * Save a selection of a deck's sections under a name. A name the deck
 * already has is that preset: its sections are replaced (`saved`, the same
 * id). `too-many` when the deck already holds `PRESETS_PER_DECK_MAX` and
 * the name is new — nothing is written. Refused (400) when a section is not
 * the deck's; 404 for no such deck.
 */
export const savePresetEndpoint = defineEndpoint({
  route: "PUT /api/flashcards/decks/:deckId/presets",
  body: z.object({
    name: z.string().trim().min(1).max(PRESET_NAME_MAX),
    nodeIds: z.array(nodeIdKind.schema).min(1).max(NODES_PER_DECK_MAX),
  }),
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("saved"), presetId: presetIdKind.schema }),
    z.object({ kind: z.literal("too-many") }),
  ]),
});

/**
 * Delete a preset (one already gone is left as it is). Only the saved
 * selection goes: the deck's picked sections and what is known of its cards
 * are untouched.
 */
export const deletePresetEndpoint = defineEndpoint({
  route: "DELETE /api/flashcards/presets/:presetId",
});
