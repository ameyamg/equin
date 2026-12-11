import { desc, eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  serveCollection,
  serveValue,
} from "@plugins/network/plugins/live/server";
import {
  billingMeterHistory,
  billingMeters,
  METER_HISTORY_PERIODS,
  type CountState,
  type MeterRow,
} from "../../core";
import { ExternalService } from "./service";
import { _billingCounts } from "./tables";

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

/** Every declared meter (the catalogue) joined with its newest count. */
async function loadMeters(): Promise<MeterRow[]> {
  const counts = await latestCounts();
  return ExternalService.getContributions().flatMap((service) =>
    "free" in service.billing
      ? []
      : Object.entries(service.billing.meters).map(([key, meter]) => {
          const id = `${service.id}.${key}`;
          return {
            id,
            label: `${service.id} · ${key}`,
            service: service.id,
            provider: service.provider,
            account: service.account,
            kind: meter.kind,
            source: meter.source,
            consoleUrl: service.consoleUrl,
            meter,
            counted: counts.get(id) ?? null,
          };
        }),
  );
}

/**
 * `billing.meters`, external over the catalogue (a data list, fixed for the
 * build) and `billing_counts`: every count written recomputes it through the
 * change feed (the declared `reads`).
 */
export const billingMetersServed = serveCollection(billingMeters, {
  source: "external",
  changes: "notified",
  reads: {
    tables: [_billingCounts],
    reason: "each meter's row carries its newest count",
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
