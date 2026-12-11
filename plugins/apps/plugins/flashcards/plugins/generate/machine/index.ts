import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { generateMoreEndpoint } from "../core";
import { assertGeneratorsPresent } from "./internal/generators-present";
import { handleGenerateMore } from "./internal/handler";
import { generateMoreJob } from "./internal/job";

export default {
  description:
    "More cards for a lesson, desktop half (the endpoint is declared needsMachine: the card kind's writer is a model call on the computer): POST /api/flashcards/nodes/:nodeId/generate marks the lesson running and enqueues flashcards.generate-more — the deck's card kind writes the cards (its writer's generate, FlashcardsServer.CardKindWriter — from the lesson's notes, the cards before it and the ones the user has met), and the first ten that pass the kind's payload check, are not in the deck yet and render are added to the lesson as generated cards in one deck write. A failure, the Claude usage limit included, is written on the row, never swallowed. Asserts once serving that every kind declaring `generates` has a writer's generate here (a throw is reported).",
  httpRoutes: {
    [generateMoreEndpoint.route]: handleGenerateMore,
  },
  register: [generateMoreJob],
  onReady: assertGeneratorsPresent,
} satisfies MachinePluginDefinition;
