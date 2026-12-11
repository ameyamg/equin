import { useState, type ReactElement } from "react";
import { closeChecked } from "@plugins/primitives/plugins/tree/core";
import {
  DeckSelector,
  RoundSizeStepper,
} from "@plugins/apps/plugins/flashcards/plugins/selector/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import type { RoundData } from "./study-screen";

const closeIcon = symbol("close");

/**
 * What the round's side pane holds — one content at a time. Settings now;
 * the card's ask-an-agent thread (the prototype's `ask` state) is the next
 * kind, added here and drawn by its own arm below.
 */
export type SideContent = { readonly kind: "settings" };

/**
 * The round's side pane (the prototype's `.pane`): a 400px column sliding in
 * at the screen's right edge, over the round on a narrow screen. Its
 * content stays drawn while it slides shut.
 */
export function SidePane({
  content,
  data,
  onClose,
}: {
  content: SideContent | null;
  data: RoundData;
  onClose: () => void;
}): ReactElement {
  const open = content !== null;
  // The last content shown, kept while the pane slides shut.
  const [shown, setShown] = useState<SideContent | null>(content);
  if (content !== null && content !== shown) setShown(content);
  return (
    <aside
      className="fc-side"
      data-open={open ? "" : undefined}
      aria-hidden={open ? undefined : true}
      inert={!open}
      aria-label="Round settings"
    >
      <Scroll className="fc-side-in">
        {shown?.kind === "settings" ? (
          <SettingsContent data={data} onClose={onClose} />
        ) : null}
      </Scroll>
    </aside>
  );
}

/** The settings (the prototype's `pane()`): the deck's selector, as on home, and the cards per round. */
function SettingsContent({
  data,
  onClose,
}: {
  data: RoundData;
  onClose: () => void;
}): ReactElement {
  const { deck, nodes, progress, generations } = data;
  return (
    <>
      <div className="fc-side-head">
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
        examples={false}
      />
      <div className="fc-side-row">
        <span>Cards per round</span>
        <RoundSizeStepper deck={deck} />
      </div>
    </>
  );
}
