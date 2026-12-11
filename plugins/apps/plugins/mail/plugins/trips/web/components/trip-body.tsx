import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  foldResource,
  ResourceErrorInline,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import { mailThreads } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type { MailTripRow } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { MailHostProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { tripColor, tripDays } from "../internal/trip-line";
import { TripItem } from "./trip-item";
import { TripMails } from "./trip-mails";

/** What an open trip reads of the surface: the threads' look, and how one opens. */
export type TripBodyHost = Pick<
  MailHostProps,
  "mailboxes" | "openThreadId" | "threadLink"
>;

/**
 * An open trip (the prototype's `tripBody`): the itinerary day by day — the
 * date in a column, then the day's reservations, each opening its mail —
 * then "Mail N" and every mail of the trip as ordinary thread rows, newest
 * first, reservations and people's alike, wherever they are filed. Drawn
 * under a trip's card in Trips and under its row in the Inbox.
 *
 * The threads are read by id from the Mail cache (`mail.threads`' point
 * set), once for both halves: an item's ticket is its thread's file.
 */
export function TripBody({
  trip,
  host,
  now,
}: {
  trip: MailTripRow;
  host: TripBodyHost;
  now: Date;
}): ReactNode {
  const fmt = useDateFormatter();
  const color = tripColor(trip.id);
  const ids = [...new Set(trip.detail.mails.map((m) => m.threadId))];
  const read = useLive(mailThreads, { ids });
  // An item's ticket is its thread's file: none until the threads are read.
  const threads = foldResource(read, {
    loading: () => null,
    error: () => null,
    ready: (rows) => new Map(rows.map((t) => [t.id, t] as const)),
  });
  const today = now.toDateString();
  return (
    <Stack
      gap="none"
      style={{ background: `color-mix(in srgb, ${color} 5%, transparent)` }}
    >
      {/* The days, then the Mail header, a hairline between each. */}
      <Stack gap="none" className="divide-y divide-border">
        {tripDays(trip.detail.items).map((day) => {
          const isToday = day.day.toDateString() === today;
          return (
            <Stack
              key={day.day.getTime()}
              direction="row"
              gap="xsm"
              align="start"
              className="px-md py-xs"
            >
              <Stack
                gap="none"
                align="center"
                className={cn("w-11 pt-xs", rigidClass())}
                aria-label={fmt.date(day.day, { weekday: "long", now })}
              >
                <Text
                  variant="eyebrow"
                  className={
                    isToday ? "text-primary-text" : "text-faint-foreground"
                  }
                >
                  {fmt.weekday(day.day, "short")}
                </Text>
                <Text
                  variant="heading"
                  className={cn("tabular-nums", isToday && "text-primary-text")}
                >
                  {day.day.getDate()}
                </Text>
              </Stack>
              <Fill>
                <Stack gap="none">
                  {day.items.map((item) => (
                    <TripItem
                      key={item.key}
                      item={item}
                      color={color}
                      thread={threads?.get(item.threadId)}
                      host={host}
                      now={now}
                    />
                  ))}
                </Stack>
              </Fill>
            </Stack>
          );
        })}
        <Line className="h-8.5 gap-xs px-lg">
          <Text variant="caption" className="font-medium text-muted-foreground">
            Mail
          </Text>
          <Text variant="caption" tone="faint" className="tabular-nums">
            {ids.length}
          </Text>
        </Line>
      </Stack>
      {read.status === "loading" ? (
        <Loading variant="rows" count={ids.length} />
      ) : read.status === "error" ? (
        <ResourceErrorInline
          variant="block"
          subject="the trip's mails"
          error={read.error}
        />
      ) : (
        <TripMails threads={read.data} host={host} />
      )}
    </Stack>
  );
}
