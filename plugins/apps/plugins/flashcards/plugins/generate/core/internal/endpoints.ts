import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";

/**
 * Write `GENERATE_COUNT` more cards for a lesson (in the background; follow
 * `flashcardsGenerations`). `running` when the lesson's last press is still
 * being written — nothing more is started. Refused (400) for a section with
 * no notes or a deck whose kind writes none; 404 for no such section.
 * Desktop-only (`needsMachine`): the kind's writer is a model call on the
 * computer — a host without it (the website's demo) answers `unavailable`.
 */
export const generateMoreEndpoint = defineEndpoint({
  route: "POST /api/flashcards/nodes/:nodeId/generate",
  needsMachine: { feature: "Writing more cards" },
  response: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("started") }),
    z.object({ kind: z.literal("running") }),
  ]),
});
