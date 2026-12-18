import type { ReactNode } from "react";
import type { ReaderMessage, ReaderThread } from "../../core";
import { readyResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { ThreadReaderFrame } from "../../web/components/thread-reader";
import { ana, me, message } from "./thread";

/**
 * The Mail reader over an HTML reply that ends with its quoted history,
 * folded behind "…" (`historyAt`): one fitted frame of the whole body,
 * clamped at the line where the history starts; "…" unfolds it. The thread
 * is short (it does not overflow the pane), the shape of
 * report-1797546289-kp5nv1: the "…" button rose 35 px for ~50 ms, the
 * scroller at 0 with nothing to scroll by, when the history was two frames
 * swapped. Drives `dom/auto-scroll/e2e/anchor-invariant.ts` (`mail-quoted-*`).
 */
export default function MailQuotedThreadExhibit(): ReactNode {
  return (
    <div className="h-dvh">
      <ThreadReaderFrame threadId={SHORT.id} read={readyResource(SHORT)} />
    </div>
  );
}

const REPLY_HTML =
  '<div dir="ltr"><p>Thanks — Thursday works for me.</p><p>I will bring the printed notes and the two layouts, so we can pick one in the room.</p><p>Sam</p></div>';

const QUOTED_PARAGRAPH =
  "Thanks for sending the plan over. I read it on the train this morning and I think the order is right: the measurements first, then the shared pieces, then each site one at a time, so nothing lands without a way to tell it works.";

/** A Gmail quote of the message replied to: ~600 px of history. */
const QUOTE_HTML = `<div class="gmail_quote"><div dir="ltr" class="gmail_attr">On Mon, Nov 2, 2026 at 10:12 AM Ana Ruiz &lt;ana@example.com&gt; wrote:<br></div><blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">${Array.from(
  { length: 6 },
  () => `<p>${QUOTED_PARAGRAPH}</p>`,
).join("")}</blockquote></div>`;

export function quotedReply(n: number, day: number): ReaderMessage {
  const html = REPLY_HTML + QUOTE_HTML;
  return {
    ...message(n, me, "Thanks — Thursday works for me.", {
      unread: true,
      day,
    }),
    html,
    historyAt: REPLY_HTML.length,
    paintsOwnColours: false,
  };
}

const SHORT: ReaderThread = {
  id: "thread-exhibit-quoted",
  subject: "Plan for the spring release",
  mailboxes: ["role:inbox"],
  unread: true,
  messages: [
    message(1, ana, "Can we go through the plan on Thursday?", {
      unread: true,
      day: 2,
    }),
    quotedReply(2, 3),
  ],
};
