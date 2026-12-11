import {
  flashcardsDecks,
  flashcardsNodes,
  flashcardsPlacements,
  type DeckId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useGenerations } from "@plugins/apps/plugins/flashcards/plugins/generate/web";
import { flashcardsProgress } from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { useLive } from "@plugins/network/plugins/live/web";

/** Every deck, live. */
export function useDecks() {
  return useLive(flashcardsDecks);
}

type Ready<R> = Extract<R, { status: "ready" }>;

/** One deck as the home pane reads it. */
export type DeckRow = Ready<ReturnType<typeof useDecks>>["data"][number];

/** One deck's sections, where its cards sit, what is known of them and its lessons' last generations — live. */
export function useDeckDetail(deckId: DeckId) {
  const nodes = useLive(flashcardsNodes, { where: { deckId } });
  const placements = useLive(flashcardsPlacements, { where: { deckId } });
  const progress = useLive(flashcardsProgress, { deckId });
  const generations = useGenerations(deckId);
  return { nodes, placements, progress, generations };
}

export type NodeRow = Ready<
  ReturnType<typeof useDeckDetail>["nodes"]
>["data"][number];

/** One (card, section) pair of a deck: where a card sits. */
export type PlacementRow = Ready<
  ReturnType<typeof useDeckDetail>["placements"]
>["data"][number];
