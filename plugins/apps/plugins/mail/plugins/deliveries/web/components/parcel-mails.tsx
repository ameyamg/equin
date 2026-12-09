import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { mailThreads } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type { MailParcelRow } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { deliveryStepsOf } from "@plugins/apps/plugins/mail/plugins/facts/core";
import {
  ThreadLine,
  type MailHostProps,
} from "@plugins/apps/plugins/mail/plugins/threads/web";
import { TONE_BG, type ParcelTone } from "./parcel-timeline";

/**
 * A parcel's mails, as an open bundle lists its mail (the prototype's
 * `parcelMails`): one ordinary thread row per conversation (`ThreadLine`:
 * the sender, the full subject, the time, the hover triage), newest first,
 * each saying on its right the step its newest mail told (a dot in the
 * parcel's colour, the step, what it said beyond it) in place of its own
 * fact. A step no mail told is only the row's four-step bar.
 *
 * Its conversations are read by id from the Mail cache (`mail.threads`'
 * point set): one that has left the cache has no row.
 */
export function ParcelMails({
  parcel,
  tone,
  host,
}: {
  parcel: MailParcelRow;
  tone: ParcelTone;
  host: Pick<MailHostProps, "mailboxes" | "openThreadId" | "threadLink">;
}): ReactNode {
  const steps = deliveryStepsOf(parcel.detail.relay);
  // Each conversation's newest mail (events are oldest first).
  const newest = new Map(
    parcel.detail.events.map((e) => [e.threadId, e] as const),
  );
  const read = useLive(mailThreads, { ids: [...newest.keys()] });
  if (read.status === "loading")
    return <Loading variant="rows" count={newest.size} />;
  if (read.status === "error")
    return (
      <ResourceErrorInline
        variant="block"
        subject="the parcel's mails"
        error={read.error}
      />
    );
  const threads = [...read.data].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  return (
    <Stack gap="none">
      {threads.map((thread) => {
        const event = newest.get(thread.id)!;
        return (
          <ThreadLine
            key={thread.id}
            thread={thread}
            host={host}
            fact={
              // At most a third of a wide row: the subject keeps its room,
              // a long note ("handed to DHL, arrives in 2-3 business days…") is cut.
              <Line className="max-w-[18rem] gap-xs">
                <span
                  aria-hidden
                  className={cn(
                    "size-[7px] rounded-full",
                    rigidClass(),
                    TONE_BG[tone],
                  )}
                />
                <Text
                  variant="caption"
                  className={cn("font-semibold", rigidClass())}
                >
                  {steps[event.step - 1]}
                </Text>
                {event.status !== null ? (
                  <Text variant="caption" tone="muted">
                    {`· ${event.status}`}
                  </Text>
                ) : null}
              </Line>
            }
          />
        );
      })}
    </Stack>
  );
}
