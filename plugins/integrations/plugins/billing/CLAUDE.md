# billing

What the third-party services equin calls cost, in one generic model.
Design: [`research/2026-12-10-integrations-billing-meters.md`](../../../../research/2026-12-10-integrations-billing-meters.md).
Phase 1a: the model, the catalogue, the metered client, counted quotas and
their reports, with Resend as the first service. Phase 1b: manual meters, the
manual-entry and custom-item endpoints, and the Debug page
([`debug/billing`](../../../debug/plugins/billing/CLAUDE.md)). Phase 1c:
adapter meters (Maps' per-SKU quotas, Claude Code's spend), services with no
client, the provider plugins' manual meters (`integrations/google-billing`,
`integrations/anthropic-billing`), "not held" and unconfirmed manual values.
Live readers, `drawsFrom` and the egress guards are later phases.

## The model (`core`)

- **Meters** have a kind (`plan`, `balance`, `quota`, `spend`), a source
  (`counted`, `live`, `manual`) and a `label` (what the page calls them).
  Declarable so far:
  - counted quotas the metered client counts, `quota({ label, unit, limit,
    period, onLimit })` (`by: "client"`) with `onLimit` required;
  - adapter meters, counted in the owner's own ledger and read by its
    adapter (`by: "adapter"`): `adaptedQuota({ label, unit, period, ledger })`
    — the count AND the limit come from the adapter (Maps' budgets are a
    config) — and `adaptedSpend({ label, period, ledger, billed })`, where
    `billed: false` is spend a plan already pays for (left out of
    pay-as-you-go);
  - manual meters, `manual({ kind, label, why, confirmEveryDays? })`.
  A plan reading says how often it bills (`per: month | year`) and may carry
  a usage limit (`extra`, Claude Max's weekly limit). A quota whose limit is
  0 is switched off: it has no edge.
- **Money** is integer micros in one currency (`EUR` / `USD`), never converted.
- **Period** is `month(zone)`, `day(zone)` or none; `periodKey(period, now)`
  names the period a count is stored under, `periodResetsAt` when it ends.
- **Readings** are one zod union per kind; a read that fails is a
  `ReadResult` failure, never a zero.
- **`pressure` / `meterLevel` / `quotaCrossings`** are pure and shared: the
  server's reports and the page's tones read the same thresholds (warn at
  80%, or a forecast past the limit).

## The guarantee (`server`)

`defineExternalService({ id, provider, account, hosts, consoleUrl, billing })`
returns the service's only client. `billing` is required: `{ meters }` or
`{ free: "<why>" }`.

- A paid service's `fetch(request, { charge })` takes a non-empty `charge`
  typed against its counted meters: a paid call with no meter has no
  spelling. A free service's `fetch(request)` takes none.
- It counts BEFORE sending (counts err high, never low): one transaction,
  one atomic upsert per charged meter and period (`billing_counts`). A
  `block` quota's upsert adds nothing when the sum would pass its limit, and
  the call answers `{ ok: false, refused: "quota", meter, resetsAt }` — nothing
  sent, no charge counted. `allow-overage` always counts. Charges are
  counted in meter-id order, so two call sites charging the same meters in
  different orders cannot deadlock.
- A request to a host the service does not declare throws; so does a call
  from a service no plugin lists in the catalogue, and a call in a process
  that installed no list entries (the check never skips).
- Service and meter ids are `[a-z0-9-]+` (they are spelled into
  `<service>.<meter>@<period>`); a period's zone is checked when declared.
- The owning plugin lists `ExternalService(handle)` in its server
  contributions: a data list, read whole on every host.

## Services with no client

`declareExternalService({ id, provider, account, transport, consoleUrl,
billing })` declares a service equin pays for but never calls over HTTP:
`transport: "subprocess"` (the Claude CLI) or `"none"` (a plan, a credit). It
has no `fetch` and no hosts, and refuses a client-counted meter (a type error
and a throw). Every entry carries its `transport` (`http` for
`defineExternalService`).

## Adapters

`BillingAdapter(defineBillingAdapter(service, { reads, watch?, read }))`, from
the plugin owning the ledger: `read` answers EVERY adapter meter of the
service (typed against its adapter meter ids) as an `AdaptedState` — a quota's
`{ periodKey, used, limit, at }` or a spend's `{ periodKey, amount, at }` —
each checked against its meter's kind. `reads` (tables or views) join
`billing.meters`' declared reads, so every write to the ledger recomputes it;
`watch` notifies it on a change no table carries (Maps' budgets config). An
adapter meter no adapter reads makes `loadMeters` throw. Today:
`google-maps/usage` (`google-maps-places`, one quota per budgeted SKU) and
`conversations/usage` (`claude-code.api-spend`, this UTC month over every
account, not billed). Adapters do not file quota reports: their owners step
down themselves (Maps' `budgetRung`).

## Manual meters and custom items

- A manual meter's reading is the newest entry the user typed
  (`billing_manual_entries`, append-only), through
  `POST /api/billing/manual-entries` — refused for a meter that is not
  manual, or a reading of another kind. Nothing typed yet reads
  `never-entered` (status `missing`), never a zero. The user may type
  `{ kind: "not-held" }` instead — they have none of it (a fork with no AI
  Pro plan) — which reads `not-held` (status `off`): out of every total, never
  attention.
- **Unconfirmed.** A typed value lapses at `unconfirmedAt(decl, reading,
  enteredAt)`: the first of its plan's `renewsAt`, the reset of a limit it
  carries (a plan's `extra.resetsAt`, a quota's `resetsAt`), its credit's
  `expiresAt` and `confirmEveryDays` after it was typed. Past that,
  `meterState` carries `unconfirmedSince` (status `unconfirmed`, attention,
  whatever level the stale value read) — computed at the reader's clock. The
  write that types it enqueues `billing.unconfirmed` at that instant, in the
  same transaction (no sweep); the job files `billing-unconfirmed` unless a
  newer value was typed since. A date already passed is refused at the
  write: every date typed is the next one.
  Known gaps: the job is scheduled only when a value is typed, so changing a
  declared meter's `confirmEveryDays` does not reschedule existing entries
  (the page still shows the lapse); and typing a new value does not close an
  open `billing-unconfirmed` report (the reports engine has no close API).
- **Custom items** are manual meters no plugin declares, added on the page:
  `billing_custom_meters`, id `custom.<slug>`, service `custom` (reserved: no
  declared service may take it). `POST /api/billing/custom-items` adds one with
  its first entry; `DELETE /api/billing/custom-items/:id` forgets it and its
  entries.
- `meterStatus(state)` is the page's and the health row's one verdict:
  `limit`, `warn`, `unconfirmed`, `missing`, `ok` or `off`.

## Reports

Filed where the fact is born: the increment that crosses a line
(`before < line ≤ after`). Counts only grow within a period, so each line
files once per meter and period; the fingerprint (meter × period × line)
keeps any repeat on one row.

- `billing-quota` (warning): the warn line (⌈80%⌉ of the limit) or the
  limit. A refused call files the limit line too, on the same fingerprint —
  so a multi-unit charge refused before the count reached the limit is
  reported, and later refusals count on that row.
- `billing-overage` (error): the first unit past an `allow-overage` limit.
- `billing-unconfirmed` (warning): a typed value lapsed with nothing new
  typed, filed by the job scheduled at the lapse; one row per entry.

Known gap: the count commits before its report is emitted (a held,
asynchronous sink). A process dying between the two loses that crossing's
report for the period; the next crossing line, or a refusal, still files.

## Live reads

- `billing.meters` — every declared meter and custom item with its newest
  count or entry, or its adapter's state (an external `all` collection over
  the catalogue, the three tables and every adapter's ledger, re-read on
  every write through its declared `reads` — a thunk over the adapters). Which period is current is the
  reader's clock: `meterState(row, now)` turns a row into a reading (zero once
  the stored count belongs to an earlier period).
- `billing.meter-history` (`{ meter }`) — one meter's counts per period,
  newest first.

<!-- AUTOGENERATED:BEGIN — do not edit; regenerated by `./equin build` -->

## Plugin reference

- Description: The external-service catalogue (ExternalService, a data list every paid or free integration declares into) and its only client: defineExternalService({ id, provider, account, hosts, consoleUrl, billing }) with billing required — { meters } or { free: why } — whose fetch(req, { charge }) counts each call on its counted meters before sending it (billing_counts, one atomic upsert per meter and period), refuses a call a blocking quota cannot take (typed, nothing sent) and files a billing-quota report at the increment that crosses a quota's warn line or limit (billing-overage past an allow-overage limit). Manual meters (manual({ kind, label, why }): plans, credits, spend no API tells) read the newest value the user typed (billing_manual_entries, append-only, written through POST /api/billing/manual-entries); custom items the user adds on the page are manual meters of the reserved custom service (billing_custom_meters, POST / DELETE /api/billing/custom-items). Serves billing.meters — every declared meter and custom item with its newest count or entry — and billing.meter-history (one meter's counts per period).
- Server:
  - Contributes:
    - `report-kind` "billing-overage"
    - `report-kind` "billing-quota"
    - `report-kind` "billing-unconfirmed"
    - `resource.declare` "billing.meter-history"
    - `resource.declare` "billing.meters"
    - `resource.declare` "billing.meters:rows"
  - Uses:
    - `database.db`
    - `database.Db`
    - `database.writeAtomically`
    - `database/sql-column.parsedJson`
    - `ids.externalIdColumn`
    - `infra/endpoints.HttpError`
    - `infra/endpoints.implement`
    - `infra/jobs.defineJob`
    - `infra/jobs.EnqueueTx`
    - `network/live.serveCollection`
    - `network/live.serveValue`
    - `reports.ReportKind`
    - `reports.ReportRow`
  - DB schema: `plugins/integrations/plugins/billing/server/internal/tables.ts`
  - Exports (types):
    - `AdaptedMeterId`
    - `AdaptedStates`
    - `AnyExternalService`
    - `Billing`
    - `BillingAdapterEntry`
    - `Charge`
    - `CountedMeterId`
    - `DeclaredService`
    - `FreeService`
    - `MeteredEntry`
    - `MeteredFetchResult`
    - `MeteredService`
    - `MeteringDeps`
    - `ServiceEntry`
    - `ServiceTransport`
  - Exports (values):
    - `_billingCounts`
    - `_billingCustomMeters`
    - `_billingManualEntries`
    - `BILLING_OVERAGE_REPORT_KIND`
    - `BILLING_QUOTA_REPORT_KIND`
    - `BILLING_UNCONFIRMED_REPORT_KIND`
    - `BillingAdapter`
    - `declareExternalService`
    - `defineBillingAdapter`
    - `defineExternalService`
    - `ExternalService`
  - Register: `defineJob('billing.unconfirmed')`
  - Resources:
    - `billing.meter-history` (push, capped: METER_HISTORY_PERIODS)
    - `billing.meters` (keyed)
    - `billing.meters:rows` (keyed, point)
  - Routes:
    - `POST /api/billing/manual-entries`
    - `POST /api/billing/custom-items`
    - `DELETE /api/billing/custom-items/:id`
- Core:
  - Uses:
    - `fields.nullable`
    - `fields/json/config.jsonField`
    - `fields/text/config.enumTextField`
    - `fields/text/config.textField`
    - `infra/endpoints.defineEndpoint`
    - `network/live.liveCollection`
    - `network/live.LiveRowsCollection`
    - `network/live.liveValue`
    - `packages/list-bound.cappedList`
    - `packages/wall-clock.wallClockToInstant`
    - `packages/wall-clock.zoneWallClock`
  - Exports (types):
    - `AdaptedMeterDecl`
    - `AdaptedQuotaDecl`
    - `AdaptedSpendDecl`
    - `AdaptedState`
    - `BalanceReading`
    - `BillingMeterHistory`
    - `CountedQuotaDecl`
    - `CountState`
    - `Currency`
    - `ManualMeterDecl`
    - `ManualState`
    - `ManualValue`
    - `MeterDecl`
    - `MeterKind`
    - `MeterLevel`
    - `MeterRow`
    - `MeterSource`
    - `MeterState`
    - `MeterStatus`
    - `Money`
    - `OnLimit`
    - `Period`
    - `PlanCycle`
    - `PlanReading`
    - `QuotaCrossing`
    - `QuotaReading`
    - `ReadFailure`
    - `Reading`
    - `ReadResult`
    - `SpendReading`
  - Exports (values):
    - `adaptedQuota`
    - `AdaptedQuotaDeclSchema`
    - `adaptedSpend`
    - `AdaptedSpendDeclSchema`
    - `AdaptedStateSchema`
    - `addCustomItem`
    - `AddCustomItemBodySchema`
    - `BalanceReadingSchema`
    - `billingMeterHistory`
    - `BillingMeterHistorySchema`
    - `billingMeters`
    - `CountedQuotaDeclSchema`
    - `CountStateSchema`
    - `CURRENCIES`
    - `CUSTOM_SERVICE`
    - `day`
    - `deleteCustomItem`
    - `formatMoney`
    - `manual`
    - `ManualMeterDeclSchema`
    - `ManualStateSchema`
    - `ManualValueSchema`
    - `METER_HISTORY_PERIODS`
    - `METER_KINDS`
    - `METER_LEVELS`
    - `METER_SOURCES`
    - `METER_STATUSES`
    - `MeterDeclSchema`
    - `meterLevel`
    - `METERS_MAX`
    - `meterState`
    - `meterStatus`
    - `money`
    - `MoneySchema`
    - `month`
    - `NO_PERIOD`
    - `ON_LIMIT`
    - `paceAtReset`
    - `periodKey`
    - `periodResetsAt`
    - `PeriodSchema`
    - `periodStartsAt`
    - `PLAN_CYCLES`
    - `PlanReadingSchema`
    - `pressure`
    - `quota`
    - `QUOTA_CROSSINGS`
    - `quotaCrossings`
    - `QuotaReadingSchema`
    - `READ_FAILURES`
    - `ReadingSchema`
    - `ReadResultSchema`
    - `setManualEntry`
    - `SetManualEntryBodySchema`
    - `SpendReadingSchema`
    - `totalsByCurrency`
    - `unconfirmedAt`
    - `WARN_FRACTION`
- Cross-plugin:
  - Imported by:
    - `conversations/usage`
    - `debug/billing`
    - `integrations/anthropic-billing`
    - `integrations/google-billing`
    - `integrations/google-maps/usage`
    - `integrations/resend`

<!-- AUTOGENERATED:END -->
