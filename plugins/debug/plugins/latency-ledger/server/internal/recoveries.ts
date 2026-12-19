import { and, asc, gte, lt } from "drizzle-orm";
import { db, type DbExecutor } from "@plugins/database/server";
import { _latencyLedgerHostMinute, _latencyLedgerRecovery } from "./tables";

/** One tab's recovery as stored (`TabRecovery`, with whose tab it was). */
export interface StoredTabRecovery {
  socket: "worktree" | "central";
  droppedAt: Date;
  endedAt: Date;
  awakeMs: number;
  censored: boolean;
  excluded: boolean;
  route: string;
  replayed: number;
  clientId: string | null;
  /** Null: the batch named no client (a bundle that predates it). */
  automated: boolean | null;
}

/**
 * Every tab recovery whose socket dropped in `[start, end)`, oldest first. A
 * few hundred a day (one per open tab per drop), so a day is read whole.
 */
export async function readTabRecoveries(
  start: Date,
  end: Date,
  exec: DbExecutor = db,
): Promise<StoredTabRecovery[]> {
  const r = _latencyLedgerRecovery;
  return exec
    .select({
      socket: r.socket,
      droppedAt: r.droppedAt,
      endedAt: r.endedAt,
      awakeMs: r.awakeMs,
      censored: r.censored,
      excluded: r.excluded,
      route: r.route,
      replayed: r.replayed,
      clientId: r.clientId,
      automated: r.automated,
    })
    .from(r)
    .where(and(gte(r.droppedAt, start), lt(r.droppedAt, end)))
    .orderBy(asc(r.droppedAt));
}

/**
 * The host's worst 1-minute load average per minute in `[start, end)` (epoch
 * ms of the minute's start → load), for the minutes the health sampler
 * recorded one. At most 1,440 a day.
 */
export async function readHostLoad(
  start: Date,
  end: Date,
  exec: DbExecutor = db,
): Promise<Map<number, number>> {
  const h = _latencyLedgerHostMinute;
  const rows = await exec
    .select({ minuteStart: h.minuteStart, maxLoad1: h.maxLoad1 })
    .from(h)
    .where(and(gte(h.minuteStart, start), lt(h.minuteStart, end)));
  const out = new Map<number, number>();
  for (const row of rows)
    if (row.maxLoad1 !== null) out.set(row.minuteStart.getTime(), row.maxLoad1);
  return out;
}
