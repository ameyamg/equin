import type { ReactNode } from "react";
import type { ReaderMessage, ReaderThread } from "../../core";
import { readyResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { OwnScrollersBelow } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { ThreadReaderFrame } from "../../web/components/thread-reader";

/**
 * The Mail reader over a static thread of five plain-text messages, as a
 * mailbox would hand it: the first read (folded) and long — opening it grows
 * the thread by far more than a screen — the next three unread (open), the
 * last a short reply (open, no fold). At 963 px tall the open messages
 * overflow the pane by a little, the shape of the thread the scroll bugs of
 * 2026-12-15 were recorded on (task-1797360286-y5s26r). Drives
 * `dom/auto-scroll/e2e/anchor-invariant.ts`. Its scrollers are owned by the
 * scroll owner (`OwnScrollersBelow`).
 */
export default function MailThreadExhibit(): ReactNode {
  return (
    <div className="h-dvh">
      {/* The thread's scroller is owned by auto-scroll's scroll owner here,
          and only here, while the owner rolls out (plan task 4). */}
      <OwnScrollersBelow>
        <ThreadReaderFrame threadId={THREAD.id} read={readyResource(THREAD)} />
      </OwnScrollersBelow>
    </div>
  );
}

const PARAGRAPHS = [
  "Thanks for sending the plan over. I read it on the train this morning and I think the order is right: the measurements first, then the shared pieces, then each site one at a time, so nothing lands without a way to tell it works.",
  "One thing I would change is the second step. It assumes the old behaviour is what everyone wants, and I am not sure it is. When I fold a section near the bottom of a long page, I expect the thing I clicked to stay under my pointer, not the top of the page.",
  "The budget numbers look fine to me. We have room for one more person in the spring if the first two weeks go as planned, and the hardware order can wait until we know which of the two layouts we keep.",
  "I also looked at the timeline again. If the review slips by a week the launch still fits before the holidays, but only if the copy is final by the first of the month. Can you check with the writers whether that is realistic?",
  "Last point: the notes from Tuesday's call are in the shared folder now. I added the open questions at the end, with a name next to each, so we can go through them quickly on Thursday instead of starting from scratch.",
];

function body(paragraphs: number, offset = 0): string {
  return Array.from(
    { length: paragraphs },
    (_, i) => PARAGRAPHS[(i + offset) % PARAGRAPHS.length]!,
  ).join("\n\n");
}

// Sized so the open messages overflow a 963 px pane by a little (~70 px).
const REPLY =
  "Sounds good — let's go through it on Thursday.\n\nI will bring the notes.\nSam";

const ana = { name: "Ana Ruiz", address: "ana@example.com" };
const ben = { name: "Ben Okafor", address: "ben@example.org" };
const chloe = { name: "Chloé Martin", address: "chloe@example.net" };
const me = { name: "Sam Lee", address: "sam@example.com" };

function message(
  n: number,
  from: ReaderMessage["from"],
  text: string,
  { unread, day }: { unread: boolean; day: number },
): ReaderMessage {
  return {
    id: `msg-${n}`,
    from,
    to: [me],
    cc: [],
    replyTo: [],
    sender: null,
    listPost: null,
    signedBy: [],
    subject: "Plan for the spring release",
    rfc822MessageId: `<exhibit-${n}@example.com>`,
    date: new Date(Date.UTC(2026, 10, day, 9 + n, 12)).toISOString(),
    unread,
    starred: false,
    isDraft: false,
    mailboxes: ["role:inbox"],
    preview: text.split("\n")[0]!,
    text,
    html: null,
    historyAt: null,
    paintsOwnColours: false,
    inlineImages: [],
    unknownCharset: null,
    attachments: [],
    reactions: [],
  };
}

const THREAD: ReaderThread = {
  id: "thread-exhibit",
  subject: "Plan for the spring release",
  mailboxes: ["role:inbox"],
  unread: true,
  messages: [
    message(1, ana, body(15), { unread: false, day: 2 }),
    message(2, ben, body(2, 1), { unread: true, day: 3 }),
    message(3, chloe, body(2, 3), { unread: true, day: 4 }),
    message(4, ana, body(3, 2), { unread: true, day: 5 }),
    message(5, me, REPLY, { unread: false, day: 6 }),
  ],
};
