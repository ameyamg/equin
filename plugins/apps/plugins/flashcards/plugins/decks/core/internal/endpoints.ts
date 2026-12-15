import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import {
  FACES_MAX,
  NODES_PER_DECK_MAX,
  ROUND_MODES,
  ROUND_SIZE_MAX,
} from "./entity";
import { nodeIdKind } from "./id-kinds";

const FaceIds = z.array(z.string().min(1)).min(1).max(FACES_MAX);

/**
 * Change what the user chose to study on a deck — every field optional, the
 * rest kept: the picked sections, the faces shown and recalled (the deck's
 * current direction, which memory and progress follow), the faces drawn on
 * the answer, the round size and
 * the last mode. Refused (400) when a section is not the deck's, a face is
 * not one of the deck's faces, or the direction is not one (an empty side, a
 * face on both).
 */
export const updateDeckSettingsEndpoint = defineEndpoint({
  route: "PATCH /api/flashcards/decks/:deckId/settings",
  body: z.object({
    pickedNodeIds: z
      .array(nodeIdKind.schema)
      .max(NODES_PER_DECK_MAX)
      .optional(),
    showFaces: FaceIds.optional(),
    recallFaces: FaceIds.optional(),
    /** The faces drawn small under the answer — any number, none included. */
    answerFaces: z.array(z.string().min(1)).max(FACES_MAX).optional(),
    roundSize: z.number().int().min(1).max(ROUND_SIZE_MAX).optional(),
    lastMode: z.enum(ROUND_MODES).optional(),
  }),
});
