import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  addCustomItem,
  deleteCustomItem,
  refreshMeter,
  setLiveMeterHeld,
  setManualEntry,
} from "../core";
import { egressBypassKind, egressUndeclaredKind } from "./internal/egress";
import {
  handleAddCustomItem,
  handleDeleteCustomItem,
  handleSetManualEntry,
} from "./internal/manual";
import {
  billingLevelKind,
  billingReadFailedKind,
  billingReadMeterJob,
  billingRefreshJob,
  handleRefreshMeter,
  handleSetLiveMeterHeld,
} from "./internal/readers";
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
  CallNotSentError,
  declareExternalService,
  defineExternalService,
  ExternalService,
  type AnyExternalService,
  type DeclaredService,
  type MeteredEntry,
  type ServiceTransport,
  type Billing,
  type Charge,
  type RuntimeHosts,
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
export {
  BILLING_LEVEL_REPORT_KIND,
  BILLING_READ_FAILED_REPORT_KIND,
  BillingReader,
  defineBillingReader,
  type BillingReaderEntry,
  type LiveMeterId,
  type ReadContext,
} from "./internal/readers";
export {
  EGRESS_BYPASS_REPORT_KIND,
  EGRESS_UNDECLARED_REPORT_KIND,
} from "./internal/egress";
export { BILLING_UNCONFIRMED_REPORT_KIND } from "./internal/unconfirmed";
export {
  BILLING_OVERAGE_REPORT_KIND,
  BILLING_QUOTA_REPORT_KIND,
} from "./internal/reports";
export {
  _billingCounts,
  _billingCustomMeters,
  _billingManualEntries,
  _billingReadings,
} from "./internal/tables";

export default {
  description:
    "The external-service catalogue (ExternalService, a data list every paid or free integration declares into) and its only client: defineExternalService({ id, provider, account, hosts, consoleUrl, billing }) with billing required — { meters } or { free: why } — whose fetch(req, { charge }) counts each call on its counted meters before sending it (billing_counts, one atomic upsert per meter and period), refuses a call a blocking quota cannot take (typed, nothing sent) and files a billing-quota report at the increment that crosses a quota's warn line or limit (billing-overage past an allow-overage limit). Manual meters (manual({ kind, label, why }): plans, credits, spend no API tells) read the newest value the user typed (billing_manual_entries, append-only, written through POST /api/billing/manual-entries); custom items the user adds on the page are manual meters of the reserved custom service (billing_custom_meters, POST / DELETE /api/billing/custom-items). Live meters (live({ kind, label, everyMinutes, cadence }) — a balance also declares its lowBelow floor, a spend its period) are read by readers their plugins contribute (BillingReader(defineBillingReader(service, meter, read)), answering a reading or why there is none): the hourly billing.refresh job queues one billing.read-meter per due meter, POST /api/billing/refresh reads one now, each read is stored in billing_readings (newest plus one a day, a year) and files billing-read-failed (never for a missing credential: that meter reads not set up) or billing-level (a spend keyed per period); POST /api/billing/live-held marks a live meter not used (never read) or takes it back. A paid service whose meters are all live or adapter-read gets a client with no charge. The egress audit's verdicts and reports (egress-undeclared-host, egress-bypass) live here; its machine half wraps fetch. Serves billing.meters — every declared meter and custom item with its newest count, entry or live read — and billing.meter-history (one meter's counts per period).",
  httpRoutes: {
    [setManualEntry.route]: handleSetManualEntry,
    [addCustomItem.route]: handleAddCustomItem,
    [deleteCustomItem.route]: handleDeleteCustomItem,
    [refreshMeter.route]: handleRefreshMeter,
    [setLiveMeterHeld.route]: handleSetLiveMeterHeld,
  },
  register: [billingUnconfirmedJob, billingRefreshJob, billingReadMeterJob],
  contributions: [
    billingQuotaKind,
    billingOverageKind,
    billingUnconfirmedKind,
    billingReadFailedKind,
    billingLevelKind,
    egressUndeclaredKind,
    egressBypassKind,
    ...billingMetersServed.declare,
    ...billingMeterHistoryServed.declare,
  ],
} satisfies ServerPluginDefinition;
