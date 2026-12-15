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
 * Why a mode found no card in the picked sections, in the deck's current
 * direction (memory is per direction: new faces make every card new).
 */
const NOTHING_TO_ASK: Record<
  RoundMode,
  { title: string; description: string }
> = {
  new: {
    title: "No new cards in what is picked",
    description:
      "Every picked card was already asked this way. Play rehearses them.",
  },
  rehearse: {
    title: "Nothing to rehearse yet",
    description:
      "The picked cards are resting, or were never asked this way. Play asks new ones.",
  },
  mix: {
    title: "Every picked card is resting",
    description: "Pick more sections, or come back later.",
  },
};

/**
 * Start a round on a deck and open it: home's Play and the finish screen's
 * Continue. A mode with nothing to ask in what is picked says why, and stays.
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
        ...NOTHING_TO_ASK[mode],
      });
      return;
    }
    openPane
      .to(roundPane, { roundId: res.roundId }, { mode: "root" })
      .open(PLAIN_GESTURE);
  };
}
