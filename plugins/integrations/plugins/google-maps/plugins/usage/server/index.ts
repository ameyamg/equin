import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { mapsUsageConfig } from "../core";
import { mapsMonthUsageServed } from "./internal/resource";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { placesService } from "./internal/billing";

export {
  mapsBudgetFor,
  mapsBudgetNow,
  mapsBudgetReads,
} from "./internal/resource";

export { sendPlacesRequest } from "./internal/billing";

export default {
  description:
    "Declares the Places API as the billing external service google-maps-places — one counted quota per billed SKU (its calls this Pacific-time month against Google's free allowance, allow-overage) and Google's IDs-only SKUs as free calls — and owns its only client: sendPlacesRequest(request, sku), the send every server-side PlacesClient carries, charges the SKU's meter in billing_counts before the call is sent (or sends an IDs-only call as a free call). Serves this month's counts live (google-maps.usage, read from billing_counts), which a caller holds against the per-SKU budgets (the google-maps-usage config: Google's free allowance minus a margin) to step down to a cheaper call before it is billed; mapsBudgetNow is the same check read on the server (for a caller with no live value, an agent's tool).",
  contributions: [
    ConfigV2.Register({ descriptor: mapsUsageConfig }),
    ...mapsMonthUsageServed.declare,
    // The Places SKUs on the billing page (Debug → Subscriptions & quotas).
    ExternalService(placesService),
  ],
} satisfies ServerPluginDefinition;
