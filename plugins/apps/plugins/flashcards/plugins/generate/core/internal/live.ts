import { liveCollection } from "@plugins/network/plugins/live/core";
import { generationsEntityRef, GENERATIONS_PER_DECK_MAX } from "./entity";

/** One deck's lessons' last generations: `useLive(flashcardsGenerations, { where: { deckId } })`. */
export const flashcardsGenerations = liveCollection("flashcards.generations", {
  from: generationsEntityRef,
  carry: {
    pick: [
      "nodeId",
      "deckId",
      "state",
      "added",
      "refused",
      "message",
      "updatedAt",
    ],
  },
  id: "nodeId",
  all: {
    by: ["deckId"],
    orderBy: [["updatedAt", "asc"]],
    max: GENERATIONS_PER_DECK_MAX,
  },
});
