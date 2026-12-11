import { sql } from "drizzle-orm";
import type { Db } from "@plugins/database/server";
import { createCoalescer } from "@plugins/packages/plugins/coalesce/core";
import { periodKey, type RateMeterDecl } from "../../core";
import { _billingCounts } from "./tables";

/**
 * One rate meter of a service, as its pacer charges it: the declared `limit`
 * per `windowSeconds` (what the pacer admits under, so the number lives in
 * the declaration only), and `observe` — told the units one window holds
 * right after a charge, it keeps the day's busiest window in `billing_counts`
 * (the count of `<service>.<meter>@<UTC day>` is that peak, not a sum), where
 * `billing.meters` shows it.
 */
export interface RateMeter {
  /** `<service>.<meter>`. */
  readonly id: string;
  readonly limit: number;
  readonly windowSeconds: number;
  /**
   * The window this meter counts (one of its `per`: one account's) holds
   * `windowUnits` now. Cheap: it writes only a new peak of the day, at most
   * one write in flight (later peaks fold into the next).
   */
  observe(windowUnits: number): void;
}

/** The handle of `decl`, the meter `id` of a service. */
export function rateMeter(
  id: string,
  decl: RateMeterDecl,
  deps: () => { db: Db; now: () => Date },
): RateMeter {
  /** The day's busiest window as this process saw it, and whether the table has it. */
  let best: { key: string; units: number; written: number } | null = null;
  const writer = createCoalescer({
    name: `billing.rate-peak:${id}`,
    run: async () => {
      if (best === null || best.units <= best.written) return;
      const { key, units } = best;
      await deps()
        .db.insert(_billingCounts)
        .values({ countKey: `${id}@${key}`, meter: id, periodKey: key, units })
        .onConflictDoUpdate({
          target: _billingCounts.countKey,
          // Several processes keep one meter (each checkout's server): the
          // stored peak is the greatest any of them saw.
          set: {
            units: sql`greatest(${_billingCounts.units}, ${units})`,
            lastCountedAt: sql`now()`,
          },
          setWhere: sql`${_billingCounts.units} < ${units}`,
        });
      if (best !== null && best.key === key)
        best.written = Math.max(best.written, units);
    },
  });
  return {
    id,
    limit: decl.limit,
    windowSeconds: decl.windowSeconds,
    observe(windowUnits) {
      if (!Number.isFinite(windowUnits) || windowUnits < 0)
        throw new Error(
          `[billing] ${id}: a window holds a non-negative number of ${decl.unit}, got ${windowUnits}`,
        );
      const key = periodKey(decl.period, deps().now());
      if (best === null || best.key !== key)
        best = { key, units: 0, written: 0 };
      if (windowUnits > best.units) best.units = Math.round(windowUnits);
      // A peak not yet in the table (a new one, or one whose write failed —
      // its run rejected loudly) is written again; folded while one runs.
      if (best.units > best.written) writer.trigger();
    },
  };
}
