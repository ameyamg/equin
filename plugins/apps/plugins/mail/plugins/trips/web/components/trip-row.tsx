import type { ReactNode } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import type { MailTripRow } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { tripCountdown, tripSub } from "../internal/trip-line";

const chevronIcon = symbol("chevron-right");

/**
 * One trip, closed (the prototype's `tripHead`): where, when and how far
 * off — its name over "Fri 11 – Tue 15 Dec · 4 nights", on the right "In 11
 * days" and under it the latest change to one of its reservations ("Return
 * flight moved to 18:20"); a chevron, turned while the trip is open (the
 * whole row opens its itinerary). Its tile is the row's lead (`TripTile`).
 */
export function TripRow({
  trip,
  now,
}: {
  trip: MailTripRow;
  now: Date;
}): ReactNode {
  const fmt = useDateFormatter();
  const news = trip.detail.news;
  return (
    <Line className="w-full gap-md">
      <Fill>
        <Stack gap="none">
          <Text variant="heading" className="truncate">
            {trip.name}
          </Text>
          <Text variant="caption" tone="faint" className="truncate">
            {tripSub(trip, now, fmt)}
          </Text>
        </Stack>
      </Fill>
      <Stack
        gap="none"
        align="end"
        className={cn("min-w-26 tabular-nums", rigidClass())}
      >
        <Text variant="label" className="font-semibold whitespace-nowrap">
          {tripCountdown(trip, now)}
        </Text>
        {news !== null ? (
          <Text
            variant="caption"
            tone="faint"
            className="max-w-60 truncate"
            title={news.text}
          >
            {news.text}
          </Text>
        ) : null}
      </Stack>
      <Center axis="both" className={cn("w-5", rigidClass())} aria-hidden>
        <Icon
          icon={chevronIcon}
          className="size-3.5 text-faint-foreground transition-transform in-aria-expanded:rotate-90 in-aria-expanded:text-foreground"
        />
      </Center>
    </Line>
  );
}
