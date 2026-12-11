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
  ReadingSchema,
  type Reading,
} from "./meters";
import { periodKey, periodResetsAt, periodStartsAt } from "./period";
import { meterLevel, type MeterLevel } from "./pressure";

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

/** A manual meter's newest entry: what the user typed, and when. */
export const ManualStateSchema = z.object({
  reading: ReadingSchema,
  enteredAt: Instant,
});
export type ManualState = z.infer<typeof ManualStateSchema>;

/**
 * The service id of the items the user adds on the page itself (plans and
 * credits no plugin declares): `custom.<slug>`. No declared service may take it.
 */
export const CUSTOM_SERVICE = "custom";

/**
 * `billing.meters`: every declared meter (the `ExternalService` catalogue)
 * and every custom item the user added, with its latest state — a counted
 * meter's newest count, a manual meter's newest entry. One row per meter,
 * bounded by {@link METERS_MAX}. The state is what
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
      /** The provider's own billing page (a custom item may have none). */
      consoleUrl: nullable(textField()),
      meter: jsonField({ schema: MeterDeclSchema }),
      counted: nullable(jsonField({ schema: CountStateSchema })),
      manual: nullable(jsonField({ schema: ManualStateSchema })),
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
 * what it says was last written (`null`: nothing yet this period) — or, for a
 * manual meter nobody has typed in yet, that it is unknown (never a zero).
 * Live meters add their arms (a failed read, never read), manual ones
 * `unconfirmed`, in later phases.
 */
export type MeterState =
  | { kind: "reading"; reading: Reading; at: string | null }
  | { kind: "never-entered" };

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
      const startsAt = periodStartsAt(decl.period, key);
      const used = current ? row.counted!.units : 0;
      return {
        kind: "reading",
        reading: {
          kind: "quota",
          used,
          limit: decl.limit,
          unit: decl.unit,
          resetsAt: resetsAt === null ? null : resetsAt.toISOString(),
          forecastAtReset:
            startsAt === null || resetsAt === null
              ? null
              : paceAtReset(used, startsAt, now, resetsAt),
        },
        at: current ? row.counted!.updatedAt : null,
      };
    }
    case "manual":
      return row.manual === null
        ? { kind: "never-entered" }
        : {
            kind: "reading",
            reading: row.manual.reading,
            at: row.manual.enteredAt,
          };
    default:
      return decl satisfies never;
  }
}

/** How far into a period a pace says anything: before, one call would forecast a flood. */
const PACE_MIN_ELAPSED = 0.05;

/**
 * Where `used` lands at `resetsAt` if the period goes on at the pace it has
 * had since `startsAt` — a straight line, since a counted meter keeps one
 * count per period. `null` too early in the period to say.
 */
export function paceAtReset(
  used: number,
  startsAt: Date,
  now: Date,
  resetsAt: Date,
): number | null {
  const elapsed = now.getTime() - startsAt.getTime();
  const length = resetsAt.getTime() - startsAt.getTime();
  if (length <= 0 || elapsed / length < PACE_MIN_ELAPSED) return null;
  return Math.round((used * length) / Math.min(elapsed, length));
}

/**
 * Where a meter stands, for the page's tones and the health row: its
 * {@link meterLevel}, or `missing` while a manual meter has no value yet (it
 * needs the user, so it reads as attention — never as fine).
 */
export type MeterStatus = MeterLevel | "missing";

/** The statuses, worst first. */
export const METER_STATUSES = [
  "limit",
  "warn",
  "missing",
  "ok",
] as const satisfies readonly MeterStatus[];

export function meterStatus(state: MeterState): MeterStatus {
  return state.kind === "never-entered" ? "missing" : meterLevel(state.reading);
}
