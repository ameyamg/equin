import type { DeckId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { flashcardsGenerations } from "../../core";

/** One deck's lessons' last generations, live. */
export function useGenerations(deckId: DeckId) {
  return useLive(flashcardsGenerations, { where: { deckId } });
}

type Ready<R> = Extract<R, { status: "ready" }>;

/** One lesson's last generation as the page reads it. */
export type GenerationRow = Ready<
  ReturnType<typeof useGenerations>
>["data"][number];
