import { getTableName } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import { queryRows } from "@plugins/database/plugins/sql-rows/core";
import { z } from "zod";
import type { DatabaseCluster } from "@plugins/database/plugins/embedded/core";
import { openShortLivedClient } from "./pool";

// A column whose value describes work IN FLIGHT in the database that wrote
// the row — a flag set when the work starts and cleared by that same
// database's process when it ends. A fork copies the row mid-flight and never
// runs the work, so nothing in the fork would ever clear it: the copy is stuck
// in a state no process of the fork owns.
//
// `SettleOnFork({ column, to, reason })` names that value once, and the fork
// writes it into every copied row before the fork is published (beside the
// fork-point stamp, so no backend ever reads the stuck value). The stored
// value is then right for every reader — a live collection, a raw route, the
// next caller — instead of each reader having to know which rows were copied.
//
// The incident: `attempts.files_pending` (true from the attempt's creation
// until main's spawn has written the checkout's files). The fork is queued
// with the conversation, so it copied the worktree's OWN attempt as pending,
// and the worktree's build read its own checkout as "files not written yet"
// for good: no transcript, edited files or commits for any conversation of
// that attempt on its own build.
//
// A DATA list, like the fork exclusions (./fork-exclusion): the build writes
// every entry down, so the fork job reads all of it without starting a
// contributor. A contributor passes the drizzle column (a rename is
// refactor-safe, a typo a tsc error); the entry is its table and column name.
export type ForkSettleValue = boolean | number | string | null;

// `to` is typed by the column: `to: false` on a text column is a tsc error,
// not a failed fork.
interface SettleOnForkInput<C extends PgColumn> {
  column: C;
  to: C["_"]["notNull"] extends true
    ? C["_"]["data"] & ForkSettleValue
    : (C["_"]["data"] & ForkSettleValue) | null;
  reason: string;
}

const SettleOnForkContribution = defineServerContribution("fork-data-settle", {
  project: (c: { column: PgColumn; to: ForkSettleValue; reason: string }) => ({
    table: getTableName(c.column.table),
    column: c.column.name,
    value: c.to,
    reason: c.reason,
  }),
  docLabel: (c: { table: string; column: string }) => `${c.table}.${c.column}`,
  data: true,
});

/** Declare a column a fork settles in its copied rows (see above). */
export function SettleOnFork<C extends PgColumn>(
  c: SettleOnForkInput<C>,
): ReturnType<typeof SettleOnForkContribution> {
  return SettleOnForkContribution(c);
}
SettleOnFork.getContributions = () =>
  SettleOnForkContribution.getContributions();
SettleOnFork.from = (
  plugins: Parameters<typeof SettleOnForkContribution.from>[0],
) => SettleOnForkContribution.from(plugins);

/** One `SettleOnFork` entry, as pure data: `public.<table>.<column>` := `value`. */
export interface ForkSettle {
  readonly table: string;
  readonly column: string;
  readonly value: ForkSettleValue;
}

const ColumnRowSchema = z.object({
  table_name: z.string(),
  column_name: z.string(),
});

/**
 * Write each declared value into every copied row of `database` (a fork's
 * temp, before it is published). A declared column the database lacks is
 * reported, not fatal — the declarations are the forking checkout's and the
 * schema is main's, which drift (a branch ahead of main's migrations). The
 * write fires the table's triggers like any update, so derived state stays
 * consistent with it.
 */
export async function settleCopiedRows(
  cluster: DatabaseCluster,
  database: string,
  settled: readonly ForkSettle[],
): Promise<void> {
  if (settled.length === 0) return;
  const pool = await openShortLivedClient(cluster, database);
  try {
    const present = new Set(
      (
        await queryRows(pool, {
          sql: `SELECT table_name::text AS table_name, column_name::text AS column_name
                  FROM information_schema.columns WHERE table_schema = 'public'`,
          row: ColumnRowSchema,
        })
      ).map((r) => `${r.table_name}.${r.column_name}`),
    );
    for (const s of settled) {
      if (!present.has(`${s.table}.${s.column}`)) {
        console.warn(
          `[db-fork] declared settle matches no column: public.${s.table}.${s.column}`,
        );
        continue;
      }
      const table = quoteIdent(s.table);
      const column = quoteIdent(s.column);
      // sql-writes:hand-written — a SettleOnFork declaration's table and column, settled on the fork's temp before it is published
      await pool.query(
        `UPDATE public.${table} SET ${column} = $1 WHERE ${column} IS DISTINCT FROM $1`,
        [s.value],
      );
    }
  } finally {
    await pool.end();
  }
}

function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}
