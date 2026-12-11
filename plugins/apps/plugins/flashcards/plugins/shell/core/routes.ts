import { defineRoute } from "@plugins/primitives/plugins/pane/core";

/**
 * The Flashcards home's route — bare `/flashcards`, the app's index. The
 * round's route is parented on it, so leaving a round (its close, the finish
 * screen's Home) goes back up to the decks. It lives in the shell so the
 * round need not import the home plugin, which opens rounds.
 */
export const flashcardsHomeRoute = defineRoute({
  id: "flashcards-home",
  segment: "",
});
