import type { ReactNode } from "react";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { mailTrips } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { MAIL_TRIPS_VIEW } from "@plugins/apps/plugins/mail/plugins/threads/core";
import type { MailReaderNoteProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { tripColor, tripSub } from "../internal/trip-line";
import { useTripsNow } from "../internal/use-now";
import { TripTile } from "./trip-tile";

const chevronIcon = symbol("chevron-right");

/**
 * Under an open mail of a trip, in the reader (the prototype's `tripNote`):
 * which trip it belongs to — its small tile, its name, "Fri 11 – Tue 15 Dec
 * · 4 nights" — and Whole trip ›, opening Trips on that trip. Nothing for a
 * mail of no trip, or before the trips are read.
 */
export function TripNote({
  threadId,
  openView,
}: MailReaderNoteProps): ReactNode {
  const read = useLive(mailTrips);
  const now = useTripsNow();
  const fmt = useDateFormatter();
  // Before the trips are read (or if they cannot be), the mail stands alone.
  const trip = foldResource(read, {
    loading: () => undefined,
    error: () => undefined,
    ready: (rows) =>
      rows.find((t) => t.detail.mails.some((m) => m.threadId === threadId)),
  });
  if (trip === undefined) return null;
  const c = tripColor(trip.id);
  return (
    <button
      type="button"
      className="group/tnote w-full rounded-lg py-xs pr-smd pl-xs text-left focus-ring"
      style={{ background: `color-mix(in srgb, ${c} 9%, var(--muted))` }}
      onClick={() => openView(MAIL_TRIPS_VIEW.id, trip.id)}
    >
      <Line className="gap-smd">
        <TripTile trip={trip} size="sm" />
        <Text variant="label" className={cn("font-semibold", rigidClass())}>
          {trip.name}
        </Text>
        <Fill>
          <Text variant="caption" className="truncate text-muted-foreground">
            {tripSub(trip, now, fmt)}
          </Text>
        </Fill>
        <Line
          className={cn(
            "gap-2xs text-faint-foreground group-hover/tnote:text-primary-text",
            rigidClass(),
          )}
        >
          <Text variant="caption">Whole trip</Text>
          <Icon icon={chevronIcon} className="size-3" />
        </Line>
      </Line>
    </button>
  );
}
