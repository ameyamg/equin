import { defineDispatchSlot } from "@plugins/primitives/plugins/slot-render/web";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import type { MailFact } from "@plugins/apps/plugins/mail/plugins/sorting/core";

/** Where a reader's card is drawn: the message it is the fact of, and how to move from it. */
export interface FactCardPlace {
  threadId: string;
  /** The message the card's fact was read from. */
  messageId: string;
  /** Another thread, opened in the reader (⌘-click: a tab). */
  threadLink: (threadId: string) => Activation;
  /** Switch Mail's list to one of its views (Deliveries). */
  openView: (viewId: string) => void;
}

export type FactCardExtraProps = FactCardPlace & { fact: MailFact };

function NoExtra(): null {
  return null;
}

export const MailFactCard = {
  /**
   * What another plugin adds under a reader card's own body, by the fact's
   * kind (a delivery's parcel timeline). None: the card alone.
   */
  Extra: defineDispatchSlot<FactCardExtraProps, MailFact["kind"]>({
    key: (p) => p.fact.kind,
    fallback: NoExtra,
    fallbackIs: "complete",
  }),
};
