import type { ReactElement } from "react";
import type { CardId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useMachineAvailability } from "@plugins/infra/plugins/endpoints/web";
import { askCardEndpoint } from "../../core";
import { splitThreads, useCardMessages, type Turn } from "../internal/reads";
import "./ask.css";

const bubbleIcon = symbol("chat-bubble");

/**
 * The faint chat bubble in a revealed card's bottom-right corner (the
 * prototype's `.ask-btn`): opens or closes the card's thread. A small
 * accent dot when the card was asked about on an earlier turn (`.has`).
 * Where asking is unavailable (a host without the computer: the website's
 * demo) it is drawn disabled, its title saying why: `aria-disabled` rather
 * than `disabled`, so the title still shows on hover and a click still stops
 * at the bubble instead of reaching the card.
 */
export function AskButton({
  cardId,
  turn,
  open,
  onToggle,
}: {
  cardId: CardId;
  turn: Turn;
  open: boolean;
  onToggle: () => void;
}): ReactElement {
  const rows = useCardMessages(cardId);
  const asking = useMachineAvailability(askCardEndpoint);
  const label = asking.available ? "Ask about this card" : asking.message;
  // Not known yet: no dot until the read says there is an earlier thread.
  const earlier =
    rows.status === "ready" && splitThreads(rows.data, turn).past.length > 0;
  return (
    <button
      type="button"
      className="fc-ask-btn"
      data-on={open ? "" : undefined}
      data-earlier={earlier ? "" : undefined}
      aria-label={label}
      aria-pressed={open}
      aria-disabled={asking.available ? undefined : true}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        if (asking.available) onToggle();
      }}
    >
      <Icon icon={bubbleIcon} />
      {/* Cut out of the bubble, in the card's ground. */}
      {earlier && <span className="fc-ask-dot cutout-regular" aria-hidden />}
    </button>
  );
}
