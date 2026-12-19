import type { FindingSource } from "@plugins/debug/plugins/slow-ops/core";
import {
  RESTART_COST_MIN_DAY_MS,
  RESTART_COST_TOP_N,
  type RestartCostOpPayload,
  type RestartCostPayload,
} from "../../core";

/** One (restart, op) row of the day, with its restart's ready instant and commit. */
export interface DayRow {
  boot: string;
  readyAt: Date;
  commit: string | null;
  source: FindingSource;
  op: string;
  count: number;
  totalMs: number;
  maxMs: number;
  calls: number;
  splitMs: number;
  cpuMs: number;
  stalledMs: number;
  dbMs: number;
  ioMs: number;
  otherAwaitedMs: number;
  queued: boolean;
  sample: string;
}

/** One op's report of the day, and the commit its occurrence names. */
export interface RankedOp<P extends RestartCostPayload = RestartCostPayload> {
  payload: P;
  /**
   * The code of the newest restart it was held in: the fix ledger judges a
   * regression on it, so an op held only before its fix deployed that day is
   * not read as having come back.
   */
  commit: string | null;
  message: string;
}

interface Acc {
  source: FindingSource;
  op: string;
  count: number;
  totalMs: number;
  maxMs: number;
  calls: number;
  splitMs: number;
  cpuMs: number;
  stalledMs: number;
  dbMs: number;
  ioMs: number;
  otherAwaitedMs: number;
  boots: Set<string>;
  newest: { at: number; commit: string | null; sample: string };
}

const s = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/**
 * A day's held work → the ops it files: summed per op over the day's
 * restarts, ranked by held own time (the top {@link RESTART_COST_TOP_N}), each
 * past {@link RESTART_COST_MIN_DAY_MS}. Queue gates (`queued` rows) are never
 * ranked: readers' summed waits follow the herd's size times the drain, not
 * what any tab waited — they are the recovery report's evidence
 * (./recovery.ts). Pure.
 */
export function rankDay(
  day: string,
  rows: readonly DayRow[],
  dayRestarts: number,
): RankedOp<RestartCostOpPayload>[] {
  const byOp = new Map<string, Acc>();
  for (const r of rows) {
    if (r.queued) continue;
    const k = `${r.source}\u0000${r.op}`;
    let a = byOp.get(k);
    if (a === undefined) {
      a = {
        source: r.source,
        op: r.op,
        count: 0,
        totalMs: 0,
        maxMs: 0,
        calls: 0,
        splitMs: 0,
        cpuMs: 0,
        stalledMs: 0,
        dbMs: 0,
        ioMs: 0,
        otherAwaitedMs: 0,
        boots: new Set(),
        newest: { at: -Infinity, commit: null, sample: "" },
      };
      byOp.set(k, a);
    }
    a.count += r.count;
    a.totalMs += r.totalMs;
    a.maxMs = Math.max(a.maxMs, r.maxMs);
    a.calls += r.calls;
    a.splitMs += r.splitMs;
    a.cpuMs += r.cpuMs;
    a.stalledMs += r.stalledMs;
    a.dbMs += r.dbMs;
    a.ioMs += r.ioMs;
    a.otherAwaitedMs += r.otherAwaitedMs;
    a.boots.add(r.boot);
    const at = r.readyAt.getTime();
    if (at > a.newest.at) a.newest = { at, commit: r.commit, sample: r.sample };
  }
  return rankWork(day, [...byOp.values()], dayRestarts);
}

function rankWork(
  day: string,
  group: Acc[],
  dayRestarts: number,
): RankedOp<RestartCostOpPayload>[] {
  const topN = RESTART_COST_TOP_N;
  group.sort((x, y) => y.totalMs - x.totalMs || x.op.localeCompare(y.op));
  const dayTotalMs = group.reduce((t, a) => t + a.totalMs, 0);
  const top = group
    .filter((a) => a.totalMs >= RESTART_COST_MIN_DAY_MS)
    .slice(0, topN);
  const entries = top.map((a, i) => ({
    rank: i + 1,
    source: a.source,
    op: a.op,
    totalMs: Math.round(a.totalMs),
    restarts: a.boots.size,
  }));
  return top.map((a, i): RankedOp<RestartCostOpPayload> => {
    const restarts = a.boots.size;
    const perRestartMs = Math.round(a.totalMs / restarts);
    const payload: RestartCostOpPayload = {
      day,
      source: a.source,
      op: a.op,
      measure: "work",
      rank: i + 1,
      totalMs: Math.round(a.totalMs),
      count: a.count,
      restarts,
      dayRestarts,
      perRestartMs,
      maxMs: Math.round(a.maxMs),
      ...(a.calls > 0 && { calls: a.calls }),
      ...(a.splitMs > 0 && {
        split: {
          coveredMs: Math.round(a.splitMs),
          cpuMs: Math.round(a.cpuMs),
          stalledMs: Math.round(a.stalledMs),
          dbMs: Math.round(a.dbMs),
          ioMs: Math.round(a.ioMs),
          otherAwaitedMs: Math.round(a.otherAwaitedMs),
        },
      }),
      sample: a.newest.sample,
      dayTotalMs: Math.round(dayTotalMs),
      dayOps: group.length,
      others: entries.filter((e) => e.rank !== i + 1),
    };
    return {
      payload,
      commit: a.newest.commit,
      message:
        `${a.op} — ${s(a.totalMs)} held across ${restarts} of ${dayRestarts} restarts on ${day} ` +
        `(${s(perRestartMs)} per restart it ran in; #${i + 1} of the day)`,
    };
  });
}

/** The parts of a split, in words: `120.0s CPU + 3.0s stalled off-CPU + 40.0s awaiting DB`. */
export function splitInWords(
  split: NonNullable<RestartCostOpPayload["split"]>,
): string {
  const parts = [`${s(split.cpuMs)} CPU`];
  if (split.stalledMs >= 50)
    parts.push(`${s(split.stalledMs)} stalled off-CPU`);
  if (split.dbMs >= 50) parts.push(`${s(split.dbMs)} awaiting DB`);
  if (split.ioMs >= 50) parts.push(`${s(split.ioMs)} awaiting I/O`);
  if (split.otherAwaitedMs >= 50)
    parts.push(`${s(split.otherAwaitedMs)} awaiting other work`);
  return parts.join(" + ");
}

/** A `YYYY-MM-DD` day's bounds. */
export function utcDayBounds(day: string): { start: Date; end: Date } {
  const start = new Date(`${day}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== day)
    throw new Error(`restart-cost: not a UTC day: ${day}`);
  return { start, end: new Date(start.getTime() + 86_400_000) };
}
