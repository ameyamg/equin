import type {
  DeckId,
  RoundMode,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { startRoundEndpoint } from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { roundPane } from "../panes";

/**
 * Start a round on a deck and open it: home's Play and the finish screen's
 * Continue. A mode with nothing to ask in what is picked says so, and stays.
 */
export function useStartRound(): (
  deckId: DeckId,
  mode: RoundMode,
  size: number,
) => Promise<void> {
  const start = useEndpointMutation(startRoundEndpoint);
  const openPane = useOpenPane();
  const toast = useToast();
  return async (deckId, mode, size) => {
    const res = await start.mutateAsync({
      params: { deckId },
      body: { mode, size },
    });
    if (res.kind === "nothing-to-ask") {
      toast({
        type: "flashcards-nothing-to-ask",
        category: "other",
        title: "Nothing to ask in what is picked",
        description: "Pick a section with cards, or another mode.",
      });
      return;
    }
    openPane
      .to(roundPane, { roundId: res.roundId }, { mode: "root" })
      .open(PLAIN_GESTURE);
  };
}
