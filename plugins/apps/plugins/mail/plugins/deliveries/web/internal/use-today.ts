import { useMemo } from "react";
import { useNow } from "@plugins/primitives/plugins/relative-time/web";

/**
 * Now, as Deliveries reads it: a parcel's section moves by days and its
 * status line by minutes, so the clock is read once a minute.
 */
export function useDeliveriesNow(): Date {
  const nowMs = useNow(60_000);
  return useMemo(() => new Date(nowMs), [nowMs]);
}
