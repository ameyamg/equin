import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { mailTrips } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { MailFoldBodyProps } from "@plugins/apps/plugins/mail/plugins/threads/web";
import { useTripsNow } from "../internal/use-now";
import { TripBody } from "./trip-body";

/**
 * A trip's Inbox row, open (the prototype's trip bundle): the same itinerary
 * and mail its card in Trips opens onto, in place of the Inbox mail folded
 * under it.
 */
export function TripFoldBody({ value, host }: MailFoldBodyProps): ReactNode {
  const read = useLive(mailTrips);
  const now = useTripsNow();
  if (read.status === "loading") return <Loading variant="rows" count={3} />;
  if (read.status === "error")
    return (
      <ResourceErrorInline
        variant="block"
        subject="the trip"
        error={read.error}
      />
    );
  const trip = read.data.find((t) => t.id === value);
  // Its id moved (an older booking mail came in): the row refolds under the
  // new one with the next read of the Inbox.
  if (trip === undefined)
    return (
      <Text variant="caption" tone="faint" className="px-lg py-sm">
        This trip has changed — it shows again in a moment.
      </Text>
    );
  return <TripBody trip={trip} host={host} now={now} />;
}
