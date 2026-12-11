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
  type CountState,
  type ManualState,
  type MeterRow,
} from "../../core";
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
      { reading: r.reading, enteredAt: r.enteredAt.toISOString() },
    ]),
  );
}

/**
 * Every declared meter (the catalogue) and every custom item, each joined
 * with its newest count or entry.
 */
export async function loadMeters(): Promise<MeterRow[]> {
  const [counts, entries, custom] = await Promise.all([
    latestCounts(),
    latestEntries(),
    db.select().from(_billingCustomMeters),
  ]);
  const declared = ExternalService.getContributions().flatMap((service) =>
    "free" in service.billing
      ? []
      : Object.entries(service.billing.meters).map(([key, meter]): MeterRow => {
          const id = `${service.id}.${key}`;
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
  }));
  return [...declared, ...added];
}

/**
 * `billing.meters`, external over the catalogue (a data list, fixed for the
 * build) and the three tables: every count, entry or custom item written
 * recomputes it through the change feed (the declared `reads`).
 */
export const billingMetersServed = serveCollection(billingMeters, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [_billingCounts, _billingManualEntries, _billingCustomMeters],
    reason:
      "each meter's row carries its newest count or entry; custom items are rows of their own",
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
