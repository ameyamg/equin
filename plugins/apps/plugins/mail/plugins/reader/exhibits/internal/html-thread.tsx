import type { ReactNode } from "react";
import type { ReaderThread } from "../../core";
import { readyResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { ThreadReaderFrame } from "../../web/components/thread-reader";
import { ana, message } from "./thread";

/**
 * The Mail reader over one HTML message several screens tall — a newsletter:
 * its body is a fitted frame that fills the pane, so the pointer rests on a
 * frame wherever the reader scrolls from. Input there goes to the frame's
 * document, never to the page; the thread's scroller is owned, and its
 * owner must still take the scroll for the reader's
 * (task-1797527454-mppq2r). Drives `e2e/wheel-over-body.ts`.
 */
export default function MailHtmlThreadExhibit(): ReactNode {
  return (
    <div className="h-dvh">
      <ThreadReaderFrame threadId={THREAD.id} read={readyResource(THREAD)} />
    </div>
  );
}

const SECTIONS = Array.from(
  { length: 12 },
  (_, i) =>
    `<tr><td style="height:360px;padding:24px;background:${i % 2 === 0 ? "#f4f1ea" : "#ffffff"};font:16px sans-serif;color:#222222">Section ${i + 1} of your year in review.</td></tr>`,
).join("");

const HTML = `<!doctype html><html><body style="margin:0;background:#ffffff"><table width="100%" cellpadding="0" cellspacing="0">${SECTIONS}</table></body></html>`;

const THREAD: ReaderThread = {
  id: "thread-exhibit-html",
  subject: "Your year in review",
  mailboxes: ["role:inbox"],
  unread: true,
  messages: [
    {
      ...message(1, ana, "Your year in review.", { unread: true, day: 2 }),
      subject: "Your year in review",
      html: HTML,
      paintsOwnColours: true,
    },
  ],
};
