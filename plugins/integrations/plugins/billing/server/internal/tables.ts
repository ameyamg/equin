import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * What equin counted against its counted meters: one row per (meter, period).
 * `count_key` (`<meter>@<period key>`) is the counting upsert's conflict
 * target; `meter` is `<service>.<meter>`, `period_key` the period's key
 * (`YYYY-MM`, `YYYY-MM-DD`, `all`). Additive: concurrent calls sum, and a
 * blocking quota's upsert refuses the increment that would pass its limit.
 * `last_counted_at` is when the latest units were counted — a write stamp,
 * not a derived `updated_at`.
 */
export const _billingCounts = pgTable(
  "billing_counts",
  {
    countKey: text("count_key").primaryKey(),
    meter: text("meter").notNull(),
    periodKey: text("period_key").notNull(),
    units: integer("units").notNull(),
    lastCountedAt: timestamp("last_counted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("billing_counts_meter_period_idx").on(t.meter, t.periodKey)],
);
