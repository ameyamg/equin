import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { getConfig, watchConfig } from "@plugins/config_v2/server";
import {
  adaptedQuota,
  month,
  type AdaptedState,
} from "@plugins/integrations/plugins/billing/core";
import {
  defineBillingAdapter,
  defineExternalService,
} from "@plugins/integrations/plugins/billing/server";
import {
  PLACES_SKUS,
  type PlacesSku,
} from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import {
  billingMonth,
  budgetField,
  mapsUsageConfig,
  type MapsUsageBudgets,
} from "../../core";
import { _googleMapsUsage } from "./tables";

/** What each budgeted SKU is called on the billing page. */
const SKU_LABEL: Record<keyof MapsUsageBudgets, string> = {
  autocomplete: "Places Autocomplete",
  placeDetailsEssentials: "Place Details Essentials",
  placeDetailsPro: "Place Details Pro",
  placeDetailsEnterprise: "Place Details Enterprise",
  placeDetailsEnterpriseAtmosphere: "Place Details Enterprise + Atmosphere",
  textSearchPro: "Text Search Pro",
  textSearchEnterprise: "Text Search Enterprise",
  textSearchEnterpriseAtmosphere: "Text Search Enterprise + Atmosphere",
  placePhoto: "Place Photos",
};

/** Every budgeted SKU with its budget field: the IDs-only SKUs are free, uncapped, and not meters. */
const BUDGETED = PLACES_SKUS.flatMap((sku) => {
  const field = budgetField(sku);
  return field === null ? [] : [{ sku, field }];
});

/**
 * The Places API as an external service: one quota per budgeted SKU, counted
 * in this plugin's own ledger (`google_maps_usage`, by `placesMeter`) and read
 * by its adapter — the limit is each SKU's budget (the `google-maps-usage`
 * config: Google's free allowance minus a margin), which `budgetRung` keeps
 * the callers under. Places calls still go through places-api's own client;
 * moving them onto this service's `fetch` is a later phase.
 */
export const placesService = defineExternalService({
  id: "google-maps-places",
  provider: "google",
  account: "cloud-billing",
  hosts: ["places.googleapis.com"],
  consoleUrl: "https://console.cloud.google.com/google/maps-apis/metrics",
  cost: {
    uncounted:
      "Billed per call past each SKU's free monthly cap (its limits), to the Cloud billing account: equin steps down at the budgets the user set (budgetRung), which may sit above the free cap. No meter here counts that spend yet; it draws on the Developer Program credit (google-cloud-credit), and Cloud spend from the BigQuery export is phase 3.",
  },
  limits: {
    meters: Object.fromEntries(
      BUDGETED.map(({ sku, field }) => [
        sku,
        adaptedQuota({
          label: SKU_LABEL[field],
          unit: "calls",
          period: month("America/Los_Angeles"),
          ledger:
            "google_maps_usage: each Places call counted per SKU before it is sent, so the count errs high",
        }),
      ]),
    ),
  },
});

/** This billing month's calls per SKU (one ledger row each), against the budgets. */
async function readPlacesStates(): Promise<Record<string, AdaptedState>> {
  const { key } = billingMonth(new Date());
  const rows = await db
    .select({
      sku: _googleMapsUsage.sku,
      calls: _googleMapsUsage.calls,
      at: _googleMapsUsage.lastCalledAt,
    })
    .from(_googleMapsUsage)
    .where(eq(_googleMapsUsage.month, key));
  const bySku = new Map(rows.map((r) => [r.sku, r]));
  const budgets = getConfig(mapsUsageConfig);
  return Object.fromEntries(
    BUDGETED.map(({ sku, field }): [PlacesSku, AdaptedState] => {
      const row = bySku.get(sku);
      return [
        sku,
        {
          kind: "quota",
          periodKey: key,
          used: row?.calls ?? 0,
          limit: budgets[field],
          at: row === undefined ? null : row.at.toISOString(),
        },
      ];
    }),
  );
}

/**
 * The adapter: re-read on every counted call (the ledger table) and on every
 * edit of the budgets (the config, which no table carries).
 */
export const placesBillingAdapter = defineBillingAdapter(placesService, {
  reads: {
    tables: [_googleMapsUsage],
    reason: "this month's Places calls per SKU, against the budgets",
  },
  watch: (notify) => {
    // watchConfig calls back at once with the current values: not a change.
    let initial = true;
    const watcher = watchConfig(mapsUsageConfig, () => {
      if (!initial) notify();
    });
    initial = false;
    return () => watcher.dispose();
  },
  read: readPlacesStates,
});
