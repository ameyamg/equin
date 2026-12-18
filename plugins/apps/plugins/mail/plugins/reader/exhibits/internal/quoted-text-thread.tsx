import type { ReactNode } from "react";
import type { ReaderMessage, ReaderThread } from "../../core";
import { readyResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { ThreadReaderFrame } from "../../web/components/thread-reader";
import { ana, me, message } from "./thread";

/**
 * The Mail reader over a plain-text reply (no HTML part) that ends with its
 * quoted history as `>` lines under an "On … wrote:" line, folded behind
 * "…" (`historyAt`, an index into the text). A short thread, the pane at 0
 * with nothing to scroll by: the text twin of `mail/thread-quoted`. Drives
 * `dom/auto-scroll/e2e/anchor-invariant.ts`' `mail-quoted-text-open-cold`.
 */
export default function MailQuotedTextThreadExhibit(): ReactNode {
  return (
    <div className="h-dvh">
      <ThreadReaderFrame threadId={THREAD.id} read={readyResource(THREAD)} />
    </div>
  );
}

const REPLY =
  "Thanks — Thursday works for me.\n\nI will bring the printed notes.\n\nSam";

const QUOTED =
  "Thanks for sending the plan over. I read it on the train this morning and\nI think the order is right: the measurements first, then the shared pieces,\nthen each site one at a time, so nothing lands without a way to tell it works.";

const HISTORY = `\n\nOn Mon, Nov 2, 2026 at 10:12 AM Ana Ruiz <ana@example.com> wrote:\n${Array.from(
  { length: 5 },
  () => QUOTED.replace(/^/gm, "> "),
).join("\n>\n")}`;

function textReply(n: number, day: number): ReaderMessage {
  return {
    ...message(n, me, REPLY + HISTORY, { unread: true, day }),
    historyAt: REPLY.length,
  };
}

const THREAD: ReaderThread = {
  id: "thread-exhibit-quoted-text",
  subject: "Plan for the spring release",
  mailboxes: ["role:inbox"],
  unread: true,
  messages: [
    message(1, ana, "Can we go through the plan on Thursday?", {
      unread: true,
      day: 2,
    }),
    textReply(2, 3),
  ],
};
