import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { billingOverageKind, billingQuotaKind } from "./internal/reports";
import {
  billingMeterHistoryServed,
  billingMetersServed,
} from "./internal/served";

export {
  defineExternalService,
  ExternalService,
  type AnyExternalService,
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
  BILLING_OVERAGE_REPORT_KIND,
  BILLING_QUOTA_REPORT_KIND,
} from "./internal/reports";
export { _billingCounts } from "./internal/tables";

export default {
  description:
    "The external-service catalogue (ExternalService, a data list every paid or free integration declares into) and its only client: defineExternalService({ id, provider, account, hosts, consoleUrl, billing }) with billing required — { meters } or { free: why } — whose fetch(req, { charge }) counts each call on its counted meters before sending it (billing_counts, one atomic upsert per meter and period), refuses a call a blocking quota cannot take (typed, nothing sent) and files a billing-quota report at the increment that crosses a quota's warn line or limit (billing-overage past an allow-overage limit). Serves billing.meters — every declared meter with its newest count — and billing.meter-history (one meter's counts per period).",
  contributions: [
    billingQuotaKind,
    billingOverageKind,
    ...billingMetersServed.declare,
    ...billingMeterHistoryServed.declare,
  ],
} satisfies ServerPluginDefinition;
