import { useMemo } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  mailParcels,
  parcelInProgress,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";

/**
 * Deliveries' count beside its view in the sidebar (the prototype's
 * `pActive`): the parcels in progress — not marked Done, and not only told
 * of by suspicious mails. Undefined while not known, and for none.
 */
export function useDeliveriesCount(): number | undefined {
  const read = useLive(mailParcels);
  return useMemo(
    () =>
      foldResource(read, {
        loading: () => undefined,
        // The view itself says why its read failed; the sidebar counts nothing.
        error: () => undefined,
        ready: (rows) => {
          const n = rows.filter(parcelInProgress).length;
          return n === 0 ? undefined : n;
        },
      }),
    [read],
  );
}
