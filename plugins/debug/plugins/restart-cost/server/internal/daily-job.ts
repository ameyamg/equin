import { z } from "zod";
import { and, asc, count, eq, gte, lt, notInArray, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@plugins/database/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { recordReportIncident } from "@plugins/reports/plugins/engine/server";
import {
  readHostLoad,
  readTabRecoveries,
} from "@plugins/debug/plugins/latency-ledger/server";
import type { RestartRecoveryPayload } from "../../core";
import { rankDay, utcDayBounds, type DayRow, type RankedOp } from "./rank";
import {
  attributeRecoveries,
  rankRecovery,
  CENSORED_REACH_MS,
  SWAP_SLACK_MS,
  type RestartAt,
} from "./recovery";
import {
  _restartCostDaysFiled,
  _restartCostOps,
  _restartCostRestarts,
} from "./tables";

/**
 * A UTC day's held findings, ranked (./rank.ts). Every (restart, op) row of the
 * restarts that became ready that day: bounded by restarts × the ops each held
 * (≤ ~130 × a few dozen), so read whole.
 */
export async function loadDay(
  day: string,
  exec: DbExecutor = db,
): Promise<{
  rows: DayRow[];
  dayRestarts: number;
}> {
  const { start, end } = utcDayBounds(day);
  const inDay = and(
    gte(_restartCostRestarts.readyAt, start),
    lt(_restartCostRestarts.readyAt, end),
  );
  const [counted] = await exec
    .select({ n: count() })
    .from(_restartCostRestarts)
    .where(and(inDay, eq(_restartCostRestarts.replayed, true)));
  if (counted === undefined)
    throw new Error("restart-cost: count() returned no row");
  const o = _restartCostOps;
  const rows = await exec
    .select({
      boot: o.boot,
      readyAt: _restartCostRestarts.readyAt,
      commit: _restartCostRestarts.commit,
      source: o.source,
      op: o.op,
      count: o.count,
      totalMs: o.totalMs,
      maxMs: o.maxMs,
      calls: o.calls,
      splitMs: o.splitMs,
      cpuMs: o.cpuMs,
      stalledMs: o.stalledMs,
      dbMs: o.dbMs,
      ioMs: o.ioMs,
      otherAwaitedMs: o.otherAwaitedMs,
      queued: o.queued,
      sample: o.sample,
    })
    .from(o)
    .innerJoin(_restartCostRestarts, eq(_restartCostRestarts.boot, o.boot))
    .where(inDay);
  return { rows, dayRestarts: counted.n };
}

/** How far past the day's edges restarts are read, so a recovery near midnight finds its restart. */
const EDGE_MS = 60 * 60_000;

/**
 * The day's recovery report (./recovery.ts), or null: every restart around
 * the day, the tab recoveries that may be a wait for one of its restarts (a
 * drop up to {@link CENSORED_REACH_MS} before the day — a cut-off cold boot —
 * to {@link SWAP_SLACK_MS} after it), and the host's load.
 */
export async function loadRecovery(
  day: string,
  rows: readonly DayRow[],
  dayRestarts: number,
  exec: DbExecutor = db,
): Promise<RankedOp<RestartRecoveryPayload> | null> {
  const { start, end } = utcDayBounds(day);
  const restarts: RestartAt[] = await exec
    .select({
      boot: _restartCostRestarts.boot,
      readyAt: _restartCostRestarts.readyAt,
      commit: _restartCostRestarts.commit,
    })
    .from(_restartCostRestarts)
    .where(
      and(
        gte(_restartCostRestarts.readyAt, new Date(start.getTime() - EDGE_MS)),
        lt(_restartCostRestarts.readyAt, new Date(end.getTime() + EDGE_MS)),
      ),
    )
    .orderBy(asc(_restartCostRestarts.readyAt));
  const recoveries = await readTabRecoveries(
    new Date(start.getTime() - CENSORED_REACH_MS),
    new Date(end.getTime() + SWAP_SLACK_MS),
    exec,
  );
  const loadByMinute = await readHostLoad(
    start,
    new Date(end.getTime() + 60_000),
    exec,
  );
  return rankRecovery({
    day,
    dayRestarts: restarts.filter((r) => r.readyAt >= start && r.readyAt < end),
    replayedRestarts: dayRestarts,
    byBoot: attributeRecoveries(restarts, recoveries),
    rows,
    loadByMinute,
  });
}

/**
 * File a day's ranking: the day's recovery report (when a restart's tabs were
 * slow to be live again) and one `restart-cost` report per op of work, as ONE
 * incident (one bell — the day's report), each occurrence naming the code of
 * the newest restart it was seen in.
 */
export async function fileRestartCost(day: string): Promise<number> {
  const { rows, dayRestarts } = await loadDay(day);
  const recovery = await loadRecovery(day, rows, dayRestarts);
  const ranked = [
    ...(recovery === null ? [] : [recovery]),
    ...rankDay(day, rows, dayRestarts),
  ];
  if (ranked.length === 0) return 0;
  await recordReportIncident(
    ranked.map((r) => ({
      kind: "restart-cost",
      source: "server-restart-cost",
      data: r.payload,
      message: r.message,
      // Null when the restart could not name its code: unknown to the fix
      // ledger, never stamped with this job's (today's) commit.
      commit: r.commit,
    })),
  );
  return ranked.length;
}

/**
 * The UTC days before today with restarts whose ranking was never filed,
 * oldest first: yesterday, and any day a run was missed (main down at the
 * job's hour) while its rows are still kept.
 */
export async function unfiledDays(
  now: Date,
  exec: DbExecutor = db,
): Promise<string[]> {
  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const day =
    sql`to_char(${_restartCostRestarts.readyAt} at time zone 'UTC', 'YYYY-MM-DD')`.mapWith(
      String,
    );
  const filed = exec
    .select({ day: _restartCostDaysFiled.day })
    .from(_restartCostDaysFiled);
  const rows = await exec
    .selectDistinct({ day })
    .from(_restartCostRestarts)
    .where(and(lt(_restartCostRestarts.readyAt, today), notInArray(day, filed)))
    .orderBy(asc(day));
  return rows.map((r) => r.day);
}

/** Mark a day filed, before filing it (at most once): false when already marked. */
export async function markDayFiled(
  day: string,
  exec: DbExecutor = db,
): Promise<boolean> {
  const marked = await exec
    .insert(_restartCostDaysFiled)
    .values({ day, filedAt: new Date() })
    .onConflictDoNothing()
    .returning({ day: _restartCostDaysFiled.day });
  return marked.length > 0;
}

/**
 * Once a day, after midnight UTC: every finished day not filed yet (a held
 * finding lands within ~10 min of its restart's ready — op-rate judges a
 * boot window by its second tick — so by 00:20 the previous day is whole).
 * Main only: the restarts that matter are main's; a worktree's are its own
 * builds. `day` re-files one day by hand, filed before or not.
 */
export const restartCostDailyJob = defineJob({
  name: "debug.restart-cost.daily",
  description:
    "Files each finished UTC day's restart cost: how long tabs waited to be live again after its restarts (when one was slow, with the gates its readers queued on as evidence), and the ops whose work was held as evidence of restarts' replays, ranked by own time.",
  hold: "seconds",
  input: z.object({
    /** A UTC day to file (`YYYY-MM-DD`), whether filed before or not. */
    day: z.string().optional(),
  }),
  event: z.never(),
  dedup: "singleton",
  schedule: { cron: "20 0 * * *" }, // daily at 00:20 UTC; main only
  async run({ input }) {
    if (input.day !== undefined) {
      await fileRestartCost(input.day);
      return;
    }
    for (const day of await unfiledDays(new Date()))
      if (await markDayFiled(day)) await fileRestartCost(day);
  },
});
