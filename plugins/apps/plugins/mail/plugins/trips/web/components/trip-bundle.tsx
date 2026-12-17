import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  mailTrips,
  type MailTripRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { MailBundleProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { useTripsNow } from "../internal/use-now";
import { TripBody } from "./trip-body";
import { TripRow } from "./trip-row";
import { TripTile } from "./trip-tile";

/**
 * The trip an Inbox bundle row stands for (`t:<id>`), read from
 * `mail.trips` (read whole, as Trips reads it): `loading` while not known,
 * `missing` once its id moved (an older booking mail came in: the row
 * refolds under the new one with the next read of the Inbox). A failed read
 * throws — the bundle's slot draws the failure.
 */
function useBundleTrip(
  value: string,
):
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "ready"; trip: MailTripRow } {
  const read = useLive(mailTrips);
  if (read.status === "loading") return { kind: "loading" };
  if (read.status === "error") throw read.error;
  const trip = read.data.find((t) => t.id === value);
  return trip === undefined ? { kind: "missing" } : { kind: "ready", trip };
}

/** A trip's Inbox row: the card Trips draws for it. */
export function TripBundleRow({ group }: MailBundleProps): ReactNode {
  const now = useTripsNow();
  const read = useBundleTrip(group.valueKey);
  if (read.kind === "loading") return <Loading variant="text" />;
  if (read.kind === "missing")
    return (
      <Text variant="caption" tone="faint">
        This trip has changed — it shows again in a moment.
      </Text>
    );
  return <TripRow trip={read.trip} now={now} />;
}

/** A trip's Inbox glyph: its tile, the size of a sender's avatar. */
export function TripBundleLeading({ group }: MailBundleProps): ReactNode {
  const read = useBundleTrip(group.valueKey);
  return read.kind === "ready" ? <TripTile trip={read.trip} size="sm" /> : null;
}

/** An open trip's Inbox body, above its threads: its itinerary. */
export function TripBundleBody({ group, host }: MailBundleProps): ReactNode {
  const now = useTripsNow();
  const read = useBundleTrip(group.valueKey);
  return read.kind === "ready" ? (
    <TripBody trip={read.trip} host={host} now={now} />
  ) : null;
}
