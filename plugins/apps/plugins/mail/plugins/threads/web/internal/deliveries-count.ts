import { useMemo } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  mailParcels,
  parcelInProgress,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { useToday } from "./upcoming-count";

/**
 * Deliveries' count beside its view in the sidebar (the prototype's
 * `pActive`): the parcels in progress — not delivered, or delivered and still
 * needing the user. Undefined while not known, and for none.
 */
export function useDeliveriesCount(): number | undefined {
  const read = useLive(mailParcels);
  const today = useToday();
  return useMemo(
    () =>
      foldResource(read, {
        loading: () => undefined,
        // The view itself says why its read failed; the sidebar counts nothing.
        error: () => undefined,
        ready: (rows) => {
          // A parcel's state moves by days only: re-counted at midnight.
          const n = rows.filter((p) =>
            parcelInProgress(p, new Date(today)),
          ).length;
          return n === 0 ? undefined : n;
        },
      }),
    [read, today],
  );
}
