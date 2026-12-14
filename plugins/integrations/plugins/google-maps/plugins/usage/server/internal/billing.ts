import { month, quota } from "@plugins/integrations/plugins/billing/core";
import { defineExternalService } from "@plugins/integrations/plugins/billing/server";
import type { PlacesSku } from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import {
  FREE_ALLOWANCE,
  isFreePlacesSku,
  type BilledPlacesSku,
} from "../../core";

/** Google bills Places on Pacific time: its free allowances reset there. */
const PLACES_MONTH = month("America/Los_Angeles");

/** What each billed SKU is called on the billing page. */
const SKU_LABEL: Record<BilledPlacesSku, string> = {
  autocomplete: "Places Autocomplete",
  "place-details-essentials": "Place Details Essentials",
  "place-details-pro": "Place Details Pro",
  "place-details-enterprise": "Place Details Enterprise",
  "place-details-enterprise-atmosphere":
    "Place Details Enterprise + Atmosphere",
  "text-search-pro": "Text Search Pro",
  "text-search-enterprise": "Text Search Enterprise",
  "text-search-enterprise-atmosphere": "Text Search Enterprise + Atmosphere",
  "place-photo": "Place Photos",
};

/**
 * A billed SKU's meter: its calls this Pacific-time month against Google's
 * free allowance. `allow-overage`: past it a call is billed, not refused —
 * the callers step down earlier, at the budgets the user set (`budgetRung`),
 * which may sit above the allowance; the first billed call files
 * `billing-overage`.
 */
const skuQuota = (sku: BilledPlacesSku) =>
  quota({
    label: SKU_LABEL[sku],
    unit: "calls",
    limit: FREE_ALLOWANCE[sku],
    period: PLACES_MONTH,
    onLimit: "allow-overage",
  });

/** Why Google's IDs-only SKUs are free calls, not meters. */
const IDS_ONLY_FREE =
  "Google bills IDs-only fields (id, name, photos, attributions) at no cost and with no monthly cap";

/**
 * The Places API (New) as an external service, and its only client: every
 * call charges its SKU's meter (counted in `billing_counts` before it is
 * sent, so the count errs high), or — an IDs-only call — is sent as one of
 * its free calls. The budgets callers step down at read the same counts
 * (`mapsMonthUsage`, `mapsBudgetFor`).
 */
export const placesService = defineExternalService({
  id: "google-maps-places",
  provider: "google",
  account: "cloud-billing",
  hosts: ["places.googleapis.com"],
  consoleUrl: "https://console.cloud.google.com/google/maps-apis/metrics",
  cost: {
    uncounted:
      "Billed per call past each SKU's free monthly allowance (its limits), to the Cloud billing account: equin steps down at the budgets the user set (budgetRung), which may sit above the allowance, and files billing-overage at the first billed call. No meter here prices that spend; it draws on the Developer Program credit (google-cloud-credit), and Cloud spend from the BigQuery export is phase 3.",
  },
  limits: {
    meters: {
      autocomplete: skuQuota("autocomplete"),
      "place-details-essentials": skuQuota("place-details-essentials"),
      "place-details-pro": skuQuota("place-details-pro"),
      "place-details-enterprise": skuQuota("place-details-enterprise"),
      "place-details-enterprise-atmosphere": skuQuota(
        "place-details-enterprise-atmosphere",
      ),
      "text-search-pro": skuQuota("text-search-pro"),
      "text-search-enterprise": skuQuota("text-search-enterprise"),
      "text-search-enterprise-atmosphere": skuQuota(
        "text-search-enterprise-atmosphere",
      ),
      "place-photo": skuQuota("place-photo"),
    } satisfies Record<BilledPlacesSku, unknown>,
  },
  freeCalls: {
    "place-details-ids": IDS_ONLY_FREE,
    "text-search-ids": IDS_ONLY_FREE,
  },
});

/**
 * Send one Places request through the service's client, billed as `sku`:
 * its meter charged first, or sent as a free call. The `send` every
 * server-side `PlacesClient` carries (`google-maps`' `getPlacesClient`).
 */
export async function sendPlacesRequest(
  request: Request,
  sku: PlacesSku,
): Promise<Response> {
  const result = isFreePlacesSku(sku)
    ? await placesService.fetch(request, { free: sku })
    : await placesService.fetch(request, {
        charge: [{ meter: sku, units: 1 }],
      });
  if (result.ok) return result.response;
  // Every Places meter is allow-overage: nothing refuses a call. A refusal
  // here is a declaration changed under this code — loud, never a provider
  // answer a caller might wait out and retry. Nothing was sent.
  throw new Error(
    `[google-maps] ${result.meter} is spent until ${result.resetsAt ?? "never"}: billing refused the call, nothing was sent`,
  );
}
