import {
  flashcardsDecks,
  flashcardsNodes,
  flashcardsPlacements,
  type DeckId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { flashcardsProgress } from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { useLive } from "@plugins/network/plugins/live/web";

/** Every deck, live. */
export function useDecks() {
  return useLive(flashcardsDecks);
}

type Ready<R> = Extract<R, { status: "ready" }>;

/** One deck as the home pane reads it. */
export type DeckRow = Ready<ReturnType<typeof useDecks>>["data"][number];

/** One deck's sections, where its cards sit and what is known of them — live. */
export function useDeckDetail(deckId: DeckId) {
  const nodes = useLive(flashcardsNodes, { where: { deckId } });
  const placements = useLive(flashcardsPlacements, { where: { deckId } });
  const progress = useLive(flashcardsProgress, { deckId });
  return { nodes, placements, progress };
}

export type NodeRow = Ready<
  ReturnType<typeof useDeckDetail>["nodes"]
>["data"][number];
