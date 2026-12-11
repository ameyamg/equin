import type { ReactElement } from "react";
import type { CardId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { splitThreads, useCardMessages, type Turn } from "../internal/reads";
import "./ask.css";

const bubbleIcon = symbol("chat-bubble");

/**
 * The faint chat bubble in a revealed card's bottom-right corner (the
 * prototype's `.ask-btn`): opens or closes the card's thread. A small
 * accent dot when the card was asked about on an earlier turn (`.has`).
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
  // Not known yet: no dot until the read says there is an earlier thread.
  const earlier =
    rows.status === "ready" && splitThreads(rows.data, turn).past.length > 0;
  return (
    <button
      type="button"
      className="fc-ask-btn"
      data-on={open ? "" : undefined}
      data-earlier={earlier ? "" : undefined}
      aria-label="Ask about this card"
      aria-pressed={open}
      title="Ask about this card"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <Icon icon={bubbleIcon} />
    </button>
  );
}
