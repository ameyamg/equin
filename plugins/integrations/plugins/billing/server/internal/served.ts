import { desc, eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  serveCollection,
  serveValue,
} from "@plugins/network/plugins/live/server";
import {
  billingMeterHistory,
  billingMeters,
  CUSTOM_SERVICE,
  METER_HISTORY_PERIODS,
  type AdaptedState,
  type CountState,
  type ManualState,
  type MeterRow,
} from "../../core";
import { BillingAdapter } from "./adapters";
import { ExternalService } from "./service";
import {
  _billingCounts,
  _billingCustomMeters,
  _billingManualEntries,
} from "./tables";

/** Each counted meter's newest count (its latest period), by meter id. */
async function latestCounts(): Promise<Map<string, CountState>> {
  const rows = await db
    .selectDistinctOn([_billingCounts.meter], {
      meter: _billingCounts.meter,
      periodKey: _billingCounts.periodKey,
      units: _billingCounts.units,
      lastCountedAt: _billingCounts.lastCountedAt,
    })
    .from(_billingCounts)
    .orderBy(_billingCounts.meter, desc(_billingCounts.periodKey));
  return new Map(
    rows.map((r) => [
      r.meter,
      {
        periodKey: r.periodKey,
        units: r.units,
        updatedAt: r.lastCountedAt.toISOString(),
      },
    ]),
  );
}

/** Each manual meter's newest entry, by meter id. */
async function latestEntries(): Promise<Map<string, ManualState>> {
  const rows = await db
    .selectDistinctOn([_billingManualEntries.meter], {
      meter: _billingManualEntries.meter,
      reading: _billingManualEntries.reading,
      enteredAt: _billingManualEntries.enteredAt,
    })
    .from(_billingManualEntries)
    .orderBy(
      _billingManualEntries.meter,
      desc(_billingManualEntries.enteredAt),
    );
  return new Map(
    rows.map((r) => [
      r.meter,
      { value: r.reading, enteredAt: r.enteredAt.toISOString() },
    ]),
  );
}

/** Every adapter's states, by meter id (`<service>.<meter>`). */
async function adaptedStates(): Promise<Map<string, AdaptedState>> {
  const read = await Promise.all(
    BillingAdapter.getContributions().map(async (a) =>
      Object.entries(await a.read()).map(
        ([key, state]) => [`${a.service}.${key}`, state] as const,
      ),
    ),
  );
  return new Map(read.flat());
}

/**
 * Every declared meter (the catalogue) and every custom item, each joined
 * with its newest count or entry, or its adapter's state. An adapter meter
 * no adapter read throws: its owner declared it and contributed no reader.
 */
export async function loadMeters(): Promise<MeterRow[]> {
  const [counts, entries, custom, adapted] = await Promise.all([
    latestCounts(),
    latestEntries(),
    db.select().from(_billingCustomMeters),
    adaptedStates(),
  ]);
  const declared = ExternalService.getContributions().flatMap((service) =>
    "free" in service.billing
      ? []
      : Object.entries(service.billing.meters).map(([key, meter]): MeterRow => {
          const id = `${service.id}.${key}`;
          const state = adapted.get(id) ?? null;
          if (
            meter.source === "counted" &&
            meter.by === "adapter" &&
            state === null
          )
            throw new Error(
              `[billing] ${id} is an adapter meter but no BillingAdapter reads it: contribute BillingAdapter(defineBillingAdapter(<its service>, …)) from the plugin declaring it`,
            );
          return {
            id,
            label: meter.label,
            service: service.id,
            provider: service.provider,
            account: service.account,
            kind: meter.kind,
            source: meter.source,
            consoleUrl: service.consoleUrl,
            meter,
            counted: counts.get(id) ?? null,
            manual: entries.get(id) ?? null,
            adapted: state,
          };
        }),
  );
  const added = custom.map((c): MeterRow => ({
    id: c.id,
    label: c.meter.label,
    service: CUSTOM_SERVICE,
    provider: c.provider,
    account: c.account,
    kind: c.meter.kind,
    source: c.meter.source,
    consoleUrl: c.consoleUrl,
    meter: c.meter,
    counted: null,
    manual: entries.get(c.id) ?? null,
    adapted: null,
  }));
  return [...declared, ...added];
}

/**
 * `billing.meters`, external over the catalogue (a data list, fixed for the
 * build), the three tables and every adapter's ledger: every count, entry or
 * custom item written, and every write to a table an adapter reads,
 * recomputes it through the change feed (the declared `reads` — a thunk, as
 * adapters register with their plugins); an adapter's `watch` (a config its
 * limits come from) notifies it while anyone reads.
 */
export const billingMetersServed = serveCollection(billingMeters, {
  source: "external",
  changes: "notified",
  reads: () => ({
    tables: [
      _billingCounts,
      _billingManualEntries,
      _billingCustomMeters,
      ...BillingAdapter.getContributions().flatMap((a) => a.reads.tables),
    ],
    reason: [
      "each meter's row carries its newest count or entry; custom items are rows of their own",
      ...BillingAdapter.getContributions().map(
        (a) => `${a.service}: ${a.reads.reason}`,
      ),
    ].join("; "),
  }),
  whileSubscribed: (notify) => {
    const stops = BillingAdapter.getContributions().flatMap((a) =>
      a.watch === undefined ? [] : [a.watch(() => notify())],
    );
    return () => {
      for (const stop of stops) stop();
    };
  },
  all: () => loadMeters(),
  rows: async (ids) => {
    const want = new Set(ids);
    return (await loadMeters()).filter((r) => want.has(r.id));
  },
  throttleMs: 1000,
});

/** `billing.meter-history`: one meter's counts, newest period first. */
export const billingMeterHistoryServed = serveValue(billingMeterHistory, {
  source: "db",
  reads: {
    tables: [_billingCounts],
    reason: "the value is the meter's rows of the table, one per period",
  },
  throttleMs: 1000,
  loader: async ({ meter }) => ({
    meter,
    counts: await db
      .select({
        periodKey: _billingCounts.periodKey,
        units: _billingCounts.units,
      })
      .from(_billingCounts)
      .where(eq(_billingCounts.meter, meter))
      .orderBy(desc(_billingCounts.periodKey))
      .limit(METER_HISTORY_PERIODS),
  }),
});
