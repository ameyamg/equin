import type { ReactNode } from "react";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type { ItemActionProps } from "@plugins/primitives/plugins/data-view/web";
import type { MailThreadRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import { roleMailboxId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import {
  offerOf,
  rarelyOpened,
  requestMailUnsubscribe,
  undoMailUnsubscribe,
  type MailUnsubscribeOffer,
} from "../../core";

const leaveIcon = symbol("notifications-off");
const leftIcon = symbol("check");

/** Facts of a sender's mail kept for one place only: a code in use, a security alert. */
const NEVER_OFFERED_KINDS: ReadonlySet<string> = new Set(["code", "alert"]);

/** The hint, in the tooltip only: "· you opened 0 of 38" for a sender rarely opened. */
function hint(o: MailUnsubscribeOffer): string {
  return rarelyOpened(o) ? ` · you opened ${o.opened} of ${o.seen}` : "";
}

/** What the button says (its tooltip and accessible name). */
export function unsubscribeLabel(o: MailUnsubscribeOffer): string {
  switch (o.state) {
    case "unsubscribed":
      return `Unsubscribed from ${o.senderName}`;
    case "pending":
      return o.requestId === null
        ? `Unsubscribing from ${o.senderName}…`
        : `Unsubscribing from ${o.senderName} · click to undo`;
    case "failed":
      return `Couldn't unsubscribe from ${o.senderName}${o.error === null ? "" : ` (${o.error})`} · ${o.via === "link" ? "click to open their page" : "click to try again"}`;
    case "offered":
      return o.via === "link"
        ? `Unsubscribe from ${o.senderName} · opens their page${hint(o)}`
        : `Unsubscribe from ${o.senderName}${hint(o)}`;
  }
}

/**
 * Whether a row shows the action: an Inbox thread whose newest received
 * message offers an unsubscribe (the prototype's), not mail carrying a code
 * or a security alert.
 */
export function showsUnsubscribe(
  row: Pick<MailThreadRow, "mailboxes" | "kind">,
  offer: MailUnsubscribeOffer | null,
): offer is MailUnsubscribeOffer {
  return (
    offer !== null &&
    row.mailboxes.includes(roleMailboxId("inbox")) &&
    (row.kind === null || !NEVER_OFFERED_KINDS.has(row.kind))
  );
}

/**
 * The row's Unsubscribe hover action, beside Done (the prototype's): one
 * click, a toast with Undo, the request made only once the undo window is
 * over (server-side). A sender with no one-click way opens their page. Once
 * asked it shows a check: Undo while it waits, then "Unsubscribed".
 */
export function RowUnsubscribe({
  row,
}: ItemActionProps<MailThreadRow>): ReactNode {
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();
  const offer = offerOf(row.unsubscribe);
  if (!showsUnsubscribe(row, offer)) return null;
  const undo = (id: string) =>
    fetchEndpoint(undoMailUnsubscribe, { id }).then((r) => {
      if (r.kind === "too-late")
        toast({
          type: "mail-unsubscribe",
          title: `Too late: already unsubscribing from ${offer.senderName}`,
          description: "",
          category: "other",
          replaces: "mail-unsubscribe",
        });
    });
  const failed = (err: unknown) =>
    toast({
      type: "mail-unsubscribe-failed",
      title: `Couldn't unsubscribe from ${offer.senderName}`,
      description: err instanceof Error ? err.message : String(err),
      category: "other",
      variant: "error",
    });
  const leave = () =>
    fetchEndpoint(
      requestMailUnsubscribe,
      {},
      { body: { threadId: row.id } },
    ).then((r) => {
      const { id } = r;
      // Not made yet: it goes once the undo window is over, and can still
      // fail (the row and the bell say so then).
      toast({
        type: "mail-unsubscribe",
        title: `Unsubscribing from ${offer.senderName}`,
        description: "",
        category: "confirmations",
        replaces: "mail-unsubscribe",
        liveAction: {
          label: "Undo",
          onClick: () => {
            undo(id).catch(failed);
          },
        },
      });
    }, failed);
  const label = unsubscribeLabel(offer);
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  if (offer.state === "pending" || offer.state === "unsubscribed") {
    const requestId = offer.requestId;
    return (
      <span onClick={stop}>
        <IconButton
          icon={leftIcon}
          label={label}
          className="text-success"
          disabled={requestId === null}
          onClick={() => {
            if (requestId !== null) return undo(requestId).catch(failed);
          }}
        />
      </span>
    );
  }
  const link = offer.link;
  return (
    // A click on an action is not a click on the row (which opens it).
    <span onClick={stop}>
      <IconButton
        icon={leaveIcon}
        label={label}
        onClick={
          offer.via === "link" && link !== null
            ? () => {
                window.open(link, "_blank", "noopener,noreferrer");
              }
            : leave
        }
      />
    </span>
  );
}
