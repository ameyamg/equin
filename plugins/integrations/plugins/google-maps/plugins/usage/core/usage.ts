import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { wholeRecord } from "@plugins/packages/plugins/list-bound/core";
import type { PlacesSku } from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import { MAPS_BILLING_MONTH } from "./billing-month";

/**
 * One billing month's calls per billed Places SKU (the `google-maps-places`
 * service's counts in `billing_counts`), live: every
 * counted call recomputes it, so a reader steps down the moment a budget is
 * spent. `resetsAt` is when the month starts over — the reader re-pins its
 * `month` param then, reading the next month's (empty) counts.
 */
export const MapsMonthUsageSchema = z.object({
  month: z.string(),
  resetsAt: z.string().datetime(),
  calls: wholeRecord(z.number().int().nonnegative(), {
    reason:
      "one entry per Places SKU called this month — the closed PLACES_SKUS set",
  }),
});
export type MapsMonthUsage = z.infer<typeof MapsMonthUsageSchema>;

export const mapsMonthUsage = liveValue("google-maps.usage", {
  schema: MapsMonthUsageSchema,
  params: { month: MAPS_BILLING_MONTH },
});

/**
 * Google's IDs-only SKUs: billed at no cost and uncapped, so they have no
 * budget and no meter — sent through the Places service as its free calls.
 */
export const FREE_PLACES_SKUS = [
  "place-details-ids",
  "text-search-ids",
] as const satisfies readonly PlacesSku[];
export type FreePlacesSku = (typeof FREE_PLACES_SKUS)[number];

/** Every SKU Google bills past a monthly free allowance. */
export type BilledPlacesSku = Exclude<PlacesSku, FreePlacesSku>;

/** Whether `sku` is one of Google's free, uncapped IDs-only SKUs. */
export function isFreePlacesSku(sku: PlacesSku): sku is FreePlacesSku {
  return (FREE_PLACES_SKUS as readonly PlacesSku[]).includes(sku);
}

/** One billed SKU's month, as declared: what it is, its free allowance and where callers step down. */
export interface PlacesSkuBudget {
  /** What the SKU is called on the billing page and the readout. */
  label: string;
  /** What in equin makes the call, and what stepping down drops. */
  pays: string;
  /**
   * Google's free monthly allowance (Pacific-time month): past it each call
   * is billed. The SKU's meter's limit.
   */
  allowance: number;
  /**
   * The month's count from which callers step down to a cheaper call
   * (`withinBudget`, `budgetRung`) — a margin under the allowance, for calls
   * made with the same key outside this app. The SKU's meter warns at this
   * same count (its `warnAt`), so the warning says the step-down started.
   * `null`: nothing steps down from this SKU (no ladder or guard asks about
   * it) — its meter warns at 80% of the allowance, and `withinBudget` refuses
   * to answer for it.
   */
  stepDownAt: number | null;
}

/**
 * Every billed SKU's month. A `Record` over every billed SKU, so a SKU added
 * to places-api is a type error here until it has an allowance and a
 * step-down line (or is declared free). Re-check Google's price list when it
 * changes. Declared, not configured: the meter's warning and the callers'
 * step-down read this one value, so they cannot disagree
 * (task-1797265786-8dry9f; the `google-maps-usage` config it replaces was
 * never changed from these defaults).
 */
export const PLACES_SKU_BUDGETS: Record<BilledPlacesSku, PlacesSkuBudget> = {
  autocomplete: {
    label: "Places Autocomplete",
    pays: "The Places search's name suggestions — where it steps down to once Text Search is spent; nothing below it.",
    allowance: 10_000,
    stepDownAt: null,
  },
  "place-details-essentials": {
    label: "Place Details Essentials",
    pays: "No caller asks for it today.",
    allowance: 10_000,
    stepDownAt: null,
  },
  "place-details-pro": {
    label: "Place Details Pro",
    pays: "Saving a place, the monthly refresh, the page place block.",
    allowance: 5_000,
    stepDownAt: null,
  },
  "place-details-enterprise": {
    label: "Place Details Enterprise",
    pays: "A place card's rating, hours, price, phone and website; past it the card shows photos and its stored facts.",
    allowance: 1_000,
    stepDownAt: 950,
  },
  "place-details-enterprise-atmosphere": {
    label: "Place Details Enterprise + Atmosphere",
    pays: "A place card's rich details with Google's summary; past it the card drops the summary.",
    allowance: 1_000,
    stepDownAt: 950,
  },
  "text-search-pro": {
    label: "Text Search Pro",
    pays: "The Places search without ratings, and the Mapstr import.",
    allowance: 5_000,
    stepDownAt: 4_800,
  },
  "text-search-enterprise": {
    label: "Text Search Enterprise",
    pays: "The Places search with ratings, prices and opening hours; past it the search drops them.",
    allowance: 1_000,
    stepDownAt: 950,
  },
  "text-search-enterprise-atmosphere": {
    label: "Text Search Enterprise + Atmosphere",
    pays: "No caller asks for it today.",
    allowance: 1_000,
    stepDownAt: null,
  },
  "place-photo": {
    label: "Place Photos",
    pays: "Card photos, new gallery thumbnails and new search-result photo strips (up to three per place, each fetched once); past it no new photo is fetched.",
    allowance: 1_000,
    stepDownAt: 950,
  },
};

/** This month's Places budget, as a reader asks it (`useMapsBudget` / `mapsBudgetNow`). */
export interface MapsBudget {
  /** Whether one more call of `sku` stays within this month's budget. */
  withinBudget: (sku: PlacesSku) => boolean;
  /** When the month — and every count — starts over (ISO). */
  resetsAt: string;
}

/** The month's count of `sku`. */
export function monthCalls(usage: MapsMonthUsage, sku: PlacesSku): number {
  return usage.calls[sku] ?? 0;
}

/**
 * Whether one more call of `sku` stays within this month's budget: its count
 * is below the SKU's step-down line (`PLACES_SKU_BUDGETS`). Throws for a
 * billed SKU with no step-down line: a ladder or guard that starts asking
 * about one must declare its line, which its meter then warns at — so the
 * warning and the step-down stay one value.
 */
export function withinBudget(usage: MapsMonthUsage, sku: PlacesSku): boolean {
  if (isFreePlacesSku(sku)) return true;
  const line = PLACES_SKU_BUDGETS[sku].stepDownAt;
  if (line === null)
    throw new Error(
      `[google-maps] ${sku} has no step-down line: declare its stepDownAt in PLACES_SKU_BUDGETS before a caller steps down from it`,
    );
  return monthCalls(usage, sku) < line;
}
