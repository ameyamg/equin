import { useMemo } from "react";
import { useNow } from "@plugins/primitives/plugins/relative-time/web";

/**
 * Now, as Trips reads it: a trip's section moves by its start and its
 * countdown by days, so the clock is read once a minute.
 */
export function useTripsNow(): Date {
  const nowMs = useNow(60_000);
  return useMemo(() => new Date(nowMs), [nowMs]);
}
