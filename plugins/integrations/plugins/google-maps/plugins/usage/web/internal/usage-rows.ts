import { PLACES_SKUS } from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import {
  budgetField,
  isFreePlacesSku,
  mapsUsageConfig,
  monthCalls,
  type BilledPlacesSku,
  type MapsMonthUsage,
  type MapsUsageBudgets,
} from "../../core";

/** Where a SKU stands this month: `near` from 80% of its budget, `spent` at it. */
export const USAGE_STATES = ["ok", "near", "spent"] as const;
export type UsageState = (typeof USAGE_STATES)[number];

const NEAR = 0.8;

/** One SKU's month, as the usage readout lists it. */
export interface UsageRow {
  sku: BilledPlacesSku;
  label: string;
  /** What the SKU pays for (the budget field's description). */
  description: string | undefined;
  calls: number;
  budget: number;
  state: UsageState;
}

/**
 * Every budgeted SKU, in SKU order — counts held against the configured
 * budgets. Google's IDs-only SKUs are free calls, never counted, so they have
 * no row.
 */
export function usageRows(
  usage: MapsMonthUsage,
  budgets: MapsUsageBudgets,
): UsageRow[] {
  const rows: UsageRow[] = [];
  for (const sku of PLACES_SKUS) {
    if (isFreePlacesSku(sku)) continue;
    const field = budgetField(sku);
    const calls = monthCalls(usage, sku);
    const budget = budgets[field];
    const meta = mapsUsageConfig.fields[field].meta;
    rows.push({
      sku,
      label: (meta.label ?? field).replace(/ \/ month$/, ""),
      description: meta.description,
      calls,
      budget,
      state: calls >= budget ? "spent" : calls >= budget * NEAR ? "near" : "ok",
    });
  }
  return rows;
}
