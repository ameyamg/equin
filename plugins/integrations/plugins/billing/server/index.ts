import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { addCustomItem, deleteCustomItem, setManualEntry } from "../core";
import {
  handleAddCustomItem,
  handleDeleteCustomItem,
  handleSetManualEntry,
} from "./internal/manual";
import { billingOverageKind, billingQuotaKind } from "./internal/reports";
import {
  billingUnconfirmedJob,
  billingUnconfirmedKind,
} from "./internal/unconfirmed";
import {
  billingMeterHistoryServed,
  billingMetersServed,
} from "./internal/served";

export {
  declareExternalService,
  defineExternalService,
  ExternalService,
  type AnyExternalService,
  type DeclaredService,
  type MeteredEntry,
  type ServiceTransport,
  type Billing,
  type Charge,
  type CountedMeterId,
  type FreeService,
  type MeteredFetchResult,
  type MeteredService,
  type MeteringDeps,
  type ServiceEntry,
} from "./internal/service";
export {
  BillingAdapter,
  defineBillingAdapter,
  type AdaptedMeterId,
  type AdaptedStates,
  type BillingAdapterEntry,
} from "./internal/adapters";
export { BILLING_UNCONFIRMED_REPORT_KIND } from "./internal/unconfirmed";
export {
  BILLING_OVERAGE_REPORT_KIND,
  BILLING_QUOTA_REPORT_KIND,
} from "./internal/reports";
export {
  _billingCounts,
  _billingCustomMeters,
  _billingManualEntries,
} from "./internal/tables";

export default {
  description:
    "The external-service catalogue (ExternalService, a data list every paid or free integration declares into) and its only client: defineExternalService({ id, provider, account, hosts, consoleUrl, billing }) with billing required — { meters } or { free: why } — whose fetch(req, { charge }) counts each call on its counted meters before sending it (billing_counts, one atomic upsert per meter and period), refuses a call a blocking quota cannot take (typed, nothing sent) and files a billing-quota report at the increment that crosses a quota's warn line or limit (billing-overage past an allow-overage limit). Manual meters (manual({ kind, label, why }): plans, credits, spend no API tells) read the newest value the user typed (billing_manual_entries, append-only, written through POST /api/billing/manual-entries); custom items the user adds on the page are manual meters of the reserved custom service (billing_custom_meters, POST / DELETE /api/billing/custom-items). Serves billing.meters — every declared meter and custom item with its newest count or entry — and billing.meter-history (one meter's counts per period).",
  httpRoutes: {
    [setManualEntry.route]: handleSetManualEntry,
    [addCustomItem.route]: handleAddCustomItem,
    [deleteCustomItem.route]: handleDeleteCustomItem,
  },
  register: [billingUnconfirmedJob],
  contributions: [
    billingQuotaKind,
    billingOverageKind,
    billingUnconfirmedKind,
    ...billingMetersServed.declare,
    ...billingMeterHistoryServed.declare,
  ],
} satisfies ServerPluginDefinition;
