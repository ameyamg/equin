import { useState, type ReactElement, type ReactNode } from "react";
import { matchResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  DataView,
  defineDataView,
} from "@plugins/primitives/plugins/data-view/web";
import type { HostedToolbarParts } from "@plugins/primitives/plugins/data-view/core";
import { flashcardsDecks } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  useDecks,
  type DeckRow,
} from "@plugins/apps/plugins/flashcards/plugins/selector/web";
import { DeckCard } from "./deck-card";
import { NewDeckButton } from "./new-deck";

const DECKS_VIEW = defineDataView("flashcards.decks");

/**
 * The deck list draws no band: the pane's header is the page's. Under the
 * decks, `+ New deck` asks an agent for one (`new-deck.tsx`) — drawn here so
 * it sits in the list's own flow, one deck gap under the last card.
 */
function BodyOnly({ body }: HostedToolbarParts): ReactElement {
  return (
    <>
      {body}
      <NewDeckButton />
    </>
  );
}
const HOSTED = { kind: "hosted", frame: BodyOnly } as const;

/**
 * Every deck as a card (the prototype's `.decks`): a DataView list whose rows
 * draw the deck card themselves. At most one card is open — the one whose
 * picker is showing; which one is this page's state, never the deck's.
 */
export function DeckList(): ReactNode {
  const result = useDecks();
  const [openId, setOpenId] = useState<string | null>(null);
  const render = (decks: readonly DeckRow[]): ReactElement => (
    <DataView<DeckRow>
      storageKey={DECKS_VIEW}
      rows={decks}
      collection={flashcardsDecks}
      rowKey={(d) => d.id}
      views={["list"]}
      readiness={result}
      toolbar={HOSTED}
      emptyState="No deck yet."
      viewOptions={{
        list: {
          // Each deck card is its own surface: no row chrome around it.
          rowChrome: "none",
          renderRow: (deck: DeckRow) => (
            <DeckCard
              deck={deck}
              open={openId === deck.id}
              onToggle={() =>
                setOpenId((cur) => (cur === deck.id ? null : deck.id))
              }
            />
          ),
        },
      }}
    />
  );
  return matchResource(result, {
    loading: () => render([]),
    error: () => render([]),
    ready: (decks) => render(decks),
  });
}
