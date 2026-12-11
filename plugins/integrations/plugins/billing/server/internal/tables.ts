import {
  integer,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { externalIdColumn } from "@plugins/ids/server";
import { parsedJson } from "@plugins/database/plugins/sql-column/server";
import {
  ManualMeterDeclSchema,
  ManualValueSchema,
  ReadResultSchema,
} from "../../core";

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

/**
 * What the user typed for a manual meter, append-only: each entry is the
 * meter's value from `entered_at` on (the newest one is its reading), and the
 * history the page can show. `meter` is `<service>.<meter>` — a declared
 * manual meter's, or a custom item's (`custom.<slug>`). Grows only as fast as
 * someone types on the page.
 */
export const _billingManualEntries = pgTable(
  "billing_manual_entries",
  {
    meter: text("meter").notNull(),
    /** A reading of the meter's kind, or `{ kind: "not-held" }`. */
    reading: parsedJson("reading", ManualValueSchema).notNull(),
    enteredAt: timestamp("entered_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  // One entry per meter and instant: the newest is the meter's reading.
  (t) => [primaryKey({ columns: [t.meter, t.enteredAt] })],
);

/**
 * The items the user added on the page that no plugin declares (a plan, a
 * credit): each a manual meter of the `custom` service, `custom.<slug>`.
 * Bounded by hand: rows are added one at a time from the page.
 */
export const _billingCustomMeters = pgTable("billing_custom_meters", {
  /** The meter's id, `custom.<slug>`. */
  id: externalIdColumn("id", {
    reason:
      "a meter id, `<service>.<meter>` — the grammar every declared meter's id has (counts, entries and reports key by it), not an id kind",
  }),
  provider: text("provider").notNull(),
  account: text("account").notNull(),
  consoleUrl: text("console_url"),
  meter: parsedJson("meter", ManualMeterDeclSchema).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * What each read of a live meter answered (`billing.read-meter`): a reading,
 * or why there was none — a failure is the meter's state, never a zero.
 * `meter` is `<service>.<meter>`. Kept: every meter's newest read, plus its
 * last read of each earlier UTC day (each write drops the same day's older
 * reads) for a year — a few hundred rows per meter at most.
 */
export const _billingReadings = pgTable(
  "billing_readings",
  {
    meter: text("meter").notNull(),
    result: parsedJson("result", ReadResultSchema).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.meter, t.readAt] })],
);
