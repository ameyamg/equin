import { useState, type ReactElement } from "react";
import { closeChecked } from "@plugins/primitives/plugins/tree/core";
import {
  DeckSelector,
  RoundSizeStepper,
} from "@plugins/apps/plugins/flashcards/plugins/selector/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  AskThread,
  type AskCard,
  type Turn,
} from "@plugins/apps/plugins/flashcards/plugins/ask/web";
import type { LastAnswer } from "@plugins/apps/plugins/flashcards/plugins/ask/core";
import { useReservesFloatingBar } from "@plugins/primitives/plugins/pane/web";
import type { RoundData } from "./study-screen";

const closeIcon = symbol("close");

/**
 * What the round's side pane holds — one content at a time: the settings,
 * or the thread asking an agent about the card on screen (its answer
 * shown).
 */
export type SideContent =
  { readonly kind: "settings" } | { readonly kind: "ask" };

/** The card on screen, for its thread: what it is, its turn, how it was last answered. */
export interface AskTarget {
  readonly card: AskCard;
  readonly turn: Turn;
  readonly last: LastAnswer;
}

/**
 * The round's side pane (the prototype's `.pane`): a 400px column sliding in
 * at the screen's right edge, over the round on a narrow screen. Its
 * content stays drawn while it slides shut.
 */
export function SidePane({
  content,
  data,
  ask,
  onClose,
}: {
  content: SideContent | null;
  data: RoundData;
  /** The card's thread target while its answer is shown; null before. */
  ask: AskTarget | null;
  onClose: () => void;
}): ReactElement {
  const open = content !== null;
  // The last content shown, kept while the pane slides shut.
  const [shown, setShown] = useState<SideContent | null>(content);
  if (content !== null && content !== shown) setShown(content);
  // The thread is the turn's: one shut by an answer is not drawn again on
  // the next card while the pane slides shut.
  const asking = shown?.kind === "ask" && ask !== null;
  // At the surface's top-right corner (solo), the pane's head is the line
  // the app's floating action bar sits on: it names itself the bar's anchor
  // and leaves the bar its room, so the bar never covers its close button.
  // Only while open: a shut pane's head is no line on screen.
  const barBand = useReservesFloatingBar() && open;
  return (
    <aside
      className="fc-side"
      data-open={open ? "" : undefined}
      data-content={shown?.kind}
      aria-hidden={open ? undefined : true}
      inert={!open}
      aria-label={asking ? "Ask about this card" : "Round settings"}
    >
      {asking ? (
        <div className="fc-side-in" data-ask="">
          <AskThread
            key={`${ask.turn.roundId}:${ask.turn.seq}`}
            card={ask.card}
            turn={ask.turn}
            last={ask.last}
            onClose={onClose}
            barBand={barBand}
          />
        </div>
      ) : (
        <Scroll className="fc-side-in">
          {shown?.kind === "settings" ? (
            <SettingsContent data={data} onClose={onClose} barBand={barBand} />
          ) : null}
        </Scroll>
      )}
    </aside>
  );
}

/** The settings (the prototype's `pane()`): the deck's selector, as on home, and the cards per round. */
function SettingsContent({
  data,
  onClose,
  barBand,
}: {
  data: RoundData;
  onClose: () => void;
  barBand: boolean;
}): ReactElement {
  const { deck, nodes, progress, generations, presets } = data;
  return (
    <>
      <div
        className={cn("fc-side-head", barBand && "anchor-floating-bar-band")}
        data-bar-band={barBand ? "" : undefined}
      >
        <b className="fc-side-title">{deck.name}</b>
        <button
          type="button"
          className="fc-icon-btn"
          aria-label="Close"
          onClick={onClose}
        >
          <Icon icon={closeIcon} />
        </button>
      </div>
      <DeckSelector
        deck={deck}
        nodes={nodes}
        picked={closeChecked(nodes, deck.pickedNodeIds)}
        progress={progress}
        generations={generations}
        presets={presets}
        examples={false}
      />
      <div className="fc-side-row">
        <span>Cards per round</span>
        <RoundSizeStepper deck={deck} />
      </div>
    </>
  );
}
