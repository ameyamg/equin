import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { generateMoreEndpoint } from "../core";
import { handleGenerateMore } from "./internal/handler";
import { generateMoreJob } from "./internal/job";

export default {
  description:
    "More cards for a lesson, desktop half (the endpoint is declared needsMachine: the deck's generator is a model call on the computer): POST /api/flashcards/nodes/:nodeId/generate marks the lesson running and enqueues flashcards.generate-more — the generator the deck's fields name writes the cards (FlashcardsServer.Generator, from the lesson's notes, the cards before it and the ones the user has met), and the first ten that pass the deck's field checks, are not in the deck yet and render are added to the lesson as generated cards in one deck write. A failure, the Claude usage limit included, is written on the row, never swallowed.",
  httpRoutes: {
    [generateMoreEndpoint.route]: handleGenerateMore,
  },
  register: [generateMoreJob],
} satisfies MachinePluginDefinition;
