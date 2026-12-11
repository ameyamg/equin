import { useMemo } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { mailTrips } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { useToday } from "./upcoming-count";

/**
 * Trips' count beside its view in the sidebar (the prototype counts every
 * trip it lists): the trips not over — ending today or later, what its view
 * lists (its locked rule "ends on or after Today"). Undefined while not
 * known, and for none.
 */
export function useTripsCount(): number | undefined {
  const read = useLive(mailTrips);
  const today = useToday();
  return useMemo(
    () =>
      foldResource(read, {
        loading: () => undefined,
        // The view itself says why its read failed; the sidebar counts nothing.
        error: () => undefined,
        ready: (rows) => {
          // A trip ends by days: re-counted at midnight.
          const n = rows.filter((t) => t.endsAt.getTime() >= today).length;
          return n === 0 ? undefined : n;
        },
      }),
    [read, today],
  );
}
