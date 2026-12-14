import { useMemo } from "react";
import { useClockParam, useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import type { IntegrationStatus } from "@plugins/auth/web";
import { MAPS_BILLING_MONTH, mapsMonthUsage } from "../../core";
import { usageRows, type UsageRow } from "./usage-rows";

export interface MapsUsageReadout {
  rows: UsageRow[];
  /** When the month — and every count — starts over (ISO). */
  resetsAt: string;
}

/** This billing month's live counts (re-pinned at its turn) as readout rows, against each SKU's declared lines. */
export function useUsageReadout(): ResourceResult<MapsUsageReadout> {
  const usage = useLive(mapsMonthUsage, {
    month: useClockParam(MAPS_BILLING_MONTH),
  });
  return useMemo(
    () =>
      mapResource(usage, (u) => ({
        rows: usageRows(u),
        resetsAt: u.resetsAt,
      })),
    [usage],
  );
}

/**
 * The usage row's Accounts badge: within budget, how many SKUs are billed,
 * stepped down, or near the allowance — each SKU's meter's warn line and
 * overage.
 */
export function useUsageStatus(): ResourceResult<IntegrationStatus> {
  return mapResource(useUsageReadout(), ({ rows }) => {
    const billed = rows.filter((r) => r.state === "billed").length;
    if (billed > 0) {
      return {
        tone: "attention",
        label: `${billed} billed`,
        summary: "Some calls went past Google's free allowance this month",
      };
    }
    const stepped = rows.filter((r) => r.state === "stepped-down").length;
    if (stepped > 0)
      return {
        tone: "attention",
        label: `${stepped} stepped down`,
        summary: "Some calls step down until the month resets",
      };
    return rows.some((r) => r.state === "near")
      ? {
          tone: "attention",
          label: "Near the free allowance",
          summary:
            "Calls that never step down are near Google's free allowance",
        }
      : { tone: "success", label: "Within budget" };
  });
}
