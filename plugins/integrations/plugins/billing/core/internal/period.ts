import { z } from "zod";
import {
  wallClockToInstant,
  zoneWallClock,
} from "@plugins/packages/plugins/wall-clock/core";

/**
 * When a meter starts over: each calendar month or day in a fixed zone (the
 * provider's billing clock — Resend resets on UTC, Google on Pacific time),
 * or never. An anchored cycle (a plan renewing on the 21st) is a later form.
 */
export const PeriodSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("month"), zone: z.string().min(1) }),
  z.object({ kind: z.literal("day"), zone: z.string().min(1) }),
  z.object({ kind: z.literal("none") }),
]);
export type Period = z.infer<typeof PeriodSchema>;

/** Each calendar month in `zone`. */
export function month(zone: string): Period {
  return { kind: "month", zone };
}

/** Each calendar day in `zone`. */
export function day(zone: string): Period {
  return { kind: "day", zone };
}

/** A meter that never starts over (a balance, a lifetime cap). */
export const NO_PERIOD: Period = { kind: "none" };

/** The key of the period that never ends. */
const ALL_TIME_KEY = "all";

const pad = (n: number): string => String(n).padStart(2, "0");

/**
 * The key of the period `now` falls in: `YYYY-MM` for a month, `YYYY-MM-DD`
 * for a day, `all` for no period. Counts are stored under it.
 */
export function periodKey(period: Period, now: Date): string {
  switch (period.kind) {
    case "month": {
      const w = zoneWallClock(now, period.zone);
      return `${w.year}-${pad(w.month)}`;
    }
    case "day": {
      const w = zoneWallClock(now, period.zone);
      return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
    }
    case "none":
      return ALL_TIME_KEY;
    default:
      return period satisfies never;
  }
}

const MONTH_KEY = /^(\d{4})-(\d{2})$/;
const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The instant the period `key` names ends — when its meter starts over —
 * or `null` for a period that never ends. Throws on a key that is not the
 * period's form: a count stored under it would be read wrong.
 */
export function periodResetsAt(period: Period, key: string): Date | null {
  switch (period.kind) {
    case "month": {
      const m = MONTH_KEY.exec(key);
      if (m === null)
        throw new Error(`periodResetsAt: "${key}" is not a YYYY-MM key`);
      const year = Number(m[1]);
      const mo = Number(m[2]);
      const next =
        mo === 12 ? { year: year + 1, month: 1 } : { year, month: mo + 1 };
      return wallClockToInstant({ ...next, day: 1 }, period.zone);
    }
    case "day": {
      const m = DAY_KEY.exec(key);
      if (m === null)
        throw new Error(`periodResetsAt: "${key}" is not a YYYY-MM-DD key`);
      // The day after, as a wall clock: Date.UTC rolls month and year ends.
      const next = new Date(
        Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1),
      );
      return wallClockToInstant(
        {
          year: next.getUTCFullYear(),
          month: next.getUTCMonth() + 1,
          day: next.getUTCDate(),
        },
        period.zone,
      );
    }
    case "none":
      if (key !== ALL_TIME_KEY)
        throw new Error(`periodResetsAt: "${key}" is not the "all" key`);
      return null;
    default:
      return period satisfies never;
  }
}

/**
 * The instant the period `key` names starts, or `null` for the period that
 * never ends (it has no start either). Throws on a key not of the period's form.
 */
export function periodStartsAt(period: Period, key: string): Date | null {
  switch (period.kind) {
    case "month": {
      const m = MONTH_KEY.exec(key);
      if (m === null)
        throw new Error(`periodStartsAt: "${key}" is not a YYYY-MM key`);
      return wallClockToInstant(
        { year: Number(m[1]), month: Number(m[2]), day: 1 },
        period.zone,
      );
    }
    case "day": {
      const m = DAY_KEY.exec(key);
      if (m === null)
        throw new Error(`periodStartsAt: "${key}" is not a YYYY-MM-DD key`);
      return wallClockToInstant(
        { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) },
        period.zone,
      );
    }
    case "none":
      if (key !== ALL_TIME_KEY)
        throw new Error(`periodStartsAt: "${key}" is not the "all" key`);
      return null;
    default:
      return period satisfies never;
  }
}
