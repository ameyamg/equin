import type { ReactNode } from "react";
import type { ReaderThread } from "../../core";
import { readyResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { ThreadReaderFrame } from "../../web/components/thread-reader";
import { ana, message } from "./thread";
import { quotedReply } from "./quoted-thread";

/**
 * `mail/thread-quoted` under three long open messages: the thread overflows
 * the pane, so "…" can be pressed with the pane scrolled.
 * Drives `dom/auto-scroll/e2e/anchor-invariant.ts` (`mail-quoted-scrolled`).
 */
export default function MailQuotedLongThreadExhibit(): ReactNode {
  return (
    <div className="h-dvh">
      <ThreadReaderFrame threadId={LONG.id} read={readyResource(LONG)} />
    </div>
  );
}

const PARAGRAPH =
  "One thing I would change is the second step. It assumes the old behaviour is what everyone wants, and I am not sure it is. When I fold a section near the bottom of a long page, I expect the thing I clicked to stay under my pointer, not the top of the page.";

const LONG: ReaderThread = {
  id: "thread-exhibit-quoted-long",
  subject: "Plan for the spring release",
  mailboxes: ["role:inbox"],
  unread: true,
  messages: [
    ...[1, 2, 3].map((n) =>
      message(n, ana, Array.from({ length: 4 }, () => PARAGRAPH).join("\n\n"), {
        unread: true,
        day: n,
      }),
    ),
    quotedReply(4, 5),
  ],
};
