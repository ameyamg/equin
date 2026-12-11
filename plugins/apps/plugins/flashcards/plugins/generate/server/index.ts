import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { generateMoreEndpoint } from "../core";
import { handleGenerateMore } from "./internal/handler";
import { generateMoreJob } from "./internal/job";
import { generationsServed } from "./internal/resources";

export { _flashcardsGenerations } from "./internal/tables";

export default {
  description:
    "More cards for a lesson, the record: flashcards_generations (each lesson's last press of \"10 more\" — running, done with how many were added and refused, or failed with why), served live as flashcards.generations per deck; POST /api/flashcards/nodes/:nodeId/generate, which marks the lesson running and enqueues flashcards.generate-more — the deck's card kind writes the cards (its server half's generate, from the lesson's notes, the cards before it and the ones the user has met), and the first ten that pass the kind's payload check, are not in the deck yet and render are added to the lesson as generated cards in one deck write. A failure, the Claude usage limit included, is written on the row, never swallowed.",
  httpRoutes: {
    [generateMoreEndpoint.route]: handleGenerateMore,
  },
  contributions: [...generationsServed.declare],
  register: [generateMoreJob],
} satisfies ServerPluginDefinition;
