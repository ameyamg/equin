import { useMemo } from "react";
import { useClockParam, useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import type { PlacesSku } from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import {
  MAPS_BILLING_MONTH,
  mapsMonthUsage,
  withinBudget,
  type MapsBudget,
} from "../../core";

/**
 * This month's live Places counts held against each SKU's step-down line —
 * loading until the counts are known (a SKU read as "spent" before they land
 * would downgrade for nothing).
 */
export function useMapsBudget(): ResourceResult<MapsBudget> {
  const usage = useLive(mapsMonthUsage, {
    month: useClockParam(MAPS_BILLING_MONTH),
  });
  return useMemo(
    () =>
      mapResource(usage, (u) => ({
        withinBudget: (sku: PlacesSku) => withinBudget(u, sku),
        resetsAt: u.resetsAt,
      })),
    [usage],
  );
}
