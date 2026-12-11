import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import {
  liveCollection,
  liveValue,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import {
  METER_KINDS,
  METER_SOURCES,
  MeterDeclSchema,
  type Reading,
} from "./meters";
import { periodKey, periodResetsAt } from "./period";

/**
 * How many meters the catalogue may declare: the bound of `billing.meters`
 * (one row per declared meter). A handful per service, a few dozen services.
 */
export const METERS_MAX = 500;

const Instant = z.string().datetime();

/** A counted meter's latest count: `units` in the period `periodKey`. */
export const CountStateSchema = z.object({
  periodKey: z.string(),
  units: z.number().int().nonnegative(),
  updatedAt: Instant,
});
export type CountState = z.infer<typeof CountStateSchema>;

/**
 * `billing.meters`: every declared meter (the `ExternalService` catalogue)
 * with its latest state — a counted meter's newest count. One row per
 * meter, bounded by the catalogue. The state is what
 * was stored, never "now": which period is current is the reader's clock
 * ({@link meterState}).
 */
export const billingMeters = liveCollection("billing.meters", {
  fields: {
    label: textField({ label: "Meter", primary: true }),
    service: textField({ label: "Service" }),
    provider: textField({ label: "Provider" }),
    account: textField({ label: "Account" }),
    kind: enumTextField(METER_KINDS, { label: "Kind" }),
    source: enumTextField(METER_SOURCES, { label: "Source" }),
  },
  carry: {
    fields: {
      /** `<service>.<meter>`: the meter's id everywhere (counts, reports). */
      id: textField(),
      /** The provider's own billing page. */
      consoleUrl: textField(),
      meter: jsonField({ schema: MeterDeclSchema }),
      counted: nullable(jsonField({ schema: CountStateSchema })),
    },
  },
  id: "id",
  all: { orderBy: [["label", "asc"]], max: METERS_MAX },
});

/** One meter as `billing.meters` lists it. */
export type MeterRow =
  typeof billingMeters extends LiveRowsCollection<infer R> ? R : never;

/** How many past periods a meter's history keeps. */
export const METER_HISTORY_PERIODS = 90;

/**
 * `billing.meter-history`: one meter's counts per period, newest first — for
 * the detail pane's chart.
 */
export const BillingMeterHistorySchema = z.object({
  meter: z.string(),
  counts: cappedList(
    z.object({ periodKey: z.string(), units: z.number().int().nonnegative() }),
    { max: METER_HISTORY_PERIODS },
  ),
});
export type BillingMeterHistory = z.infer<typeof BillingMeterHistorySchema>;

export const billingMeterHistory = liveValue("billing.meter-history", {
  schema: BillingMeterHistorySchema,
  params: { meter: z.string().min(1) },
});

/**
 * A meter's state at an instant, as a reader shows it: its reading, and when
 * what it says was last written (`null`: nothing yet this period). Live and
 * manual meters add their arms (a failed read, never read, unconfirmed).
 */
export type MeterState = {
  kind: "reading";
  reading: Reading;
  at: string | null;
};

/**
 * A meter's state at `now`: a counted quota's use in the period `now` falls
 * in (zero once its stored count belongs to an earlier period — the meter
 * started over).
 */
export function meterState(row: MeterRow, now: Date): MeterState {
  const decl = row.meter;
  switch (decl.source) {
    case "counted": {
      const key = periodKey(decl.period, now);
      const current = row.counted !== null && row.counted.periodKey === key;
      const resetsAt = periodResetsAt(decl.period, key);
      return {
        kind: "reading",
        reading: {
          kind: "quota",
          used: current ? row.counted!.units : 0,
          limit: decl.limit,
          unit: decl.unit,
          resetsAt: resetsAt === null ? null : resetsAt.toISOString(),
          forecastAtReset: null,
        },
        at: current ? row.counted!.updatedAt : null,
      };
    }
    default:
      return decl.source satisfies never;
  }
}
