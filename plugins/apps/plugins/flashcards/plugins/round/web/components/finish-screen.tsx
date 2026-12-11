import type { ReactElement } from "react";
import type { RoundMode } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useCardKindParts } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import { RoundSizeStepper } from "@plugins/apps/plugins/flashcards/plugins/selector/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import {
  Button,
  keyActivatesFocusedControl,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { gestureOf } from "@plugins/primitives/plugins/link-gesture/web";
import { useSurfaceShortcuts } from "@plugins/primitives/plugins/shortcuts/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useStartRound } from "../internal/use-start-round";
import { roundPane } from "../panes";
import type { RoundData } from "./study-screen";

const checkIcon = symbol("check");

/**
 * The finish screen (the prototype's `.done`, scene `done`): how many cards
 * were done (of how many, for a round stopped before its queue emptied), the ones that took more than one try, then Continue with — a
 * round size of any number and New cards / Mix / Rehearse (the deck's last
 * mode marked; Enter starts it), the misses coming first — and Home.
 */
export function FinishScreen({ data }: { data: RoundData }): ReactElement {
  const { view, deck, progress, state } = data;
  const parts = useCardKindParts(deck.kind);
  const start = useStartRound();
  const back = roundPane.useBack();
  const go = (mode: RoundMode) => start(deck.id, mode, deck.roundSize);
  useSurfaceShortcuts([
    {
      id: "flashcards.continue",
      keys: "enter",
      label: "Continue with the last mode",
      group: "Flashcards",
      // Enter on a mode button reached by keyboard starts that mode.
      when: (e: KeyboardEvent) => !keyActivatesFocusedControl(e),
      handler: () => void go(deck.lastMode),
    },
  ]);

  const gone = new Set(view.goneCardIds);
  const done = view.round.items.filter((id) => !gone.has(id));
  // A stopped round says how far it got: only the cards cleared (answered
  // right, after any misses) are done, never the ones left in its queue.
  const left = new Set(state.queue);
  const cleared = done.filter((id) => !left.has(id));
  const stopped = cleared.length < done.length;
  const again = done.filter((id) => state.missed.has(id));
  const modes: readonly { mode: RoundMode; name: string; sub: string }[] = [
    {
      mode: "new",
      name: "New cards",
      sub: `${progress.picked.unseen} not seen yet`,
    },
    { mode: "mix", name: "Mix", sub: "new and known" },
    {
      mode: "rehearse",
      name: "Rehearse",
      sub: `${progress.picked.known} known, resting`,
    },
  ];
  const Chip = parts?.CardChip;
  return (
    <Scroll className="fc-round-main">
      <div className="fc-done">
        <div className="fc-tick">
          <Icon icon={checkIcon} />
        </div>
        <h1 className="fc-done-title">
          {stopped
            ? `${cleared.length} of ${done.length} cards done`
            : `${done.length} cards done`}
        </h1>
        <div className="fc-done-sum">
          {again.length > 0
            ? `${again.length} took more than one try`
            : stopped
              ? "Stopped before the end"
              : "All right the first time"}
        </div>
        {again.length > 0 ? (
          <div className="fc-missed">
            {again.map((id) => {
              const card = data.cards.get(id);
              if (card === undefined)
                throw new Error(`flashcards round: card ${id} not read`);
              return (
                <span key={id} className="fc-missed-card">
                  {Chip !== undefined ? (
                    <Chip payload={card.payload} derived={card.derived} />
                  ) : parts !== null ? (
                    parts.kind.summary(card.payload)
                  ) : (
                    id
                  )}
                </span>
              );
            })}
          </div>
        ) : null}
        <div className="fc-next">
          <div className="fc-next-head">
            <span>Continue with</span>
            <RoundSizeStepper deck={deck} />
          </div>
          <div className="fc-modes">
            {modes.map(({ mode, name, sub }) => (
              <Button
                key={mode}
                variant="outline"
                className="fc-mode"
                data-last={deck.lastMode === mode ? "" : undefined}
                onClick={() => go(mode)}
              >
                {name}
                <small>{sub}</small>
              </Button>
            ))}
          </div>
          {again.length > 0 ? (
            <div className="fc-next-note">
              The {again.length} you missed come first
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="fc-back-home"
          disabled={back === null}
          onClick={(e) => back?.(gestureOf(e))}
        >
          Home
        </button>
      </div>
    </Scroll>
  );
}
