import {
  RESTART_RECOVERY_DAY_GATES,
  RESTART_RECOVERY_EVIDENCE,
  RESTART_RECOVERY_LISTED,
  RESTART_RECOVERY_SLOW_MS,
  type RestartRecoveryPayload,
  type SlowRestart,
} from "../../core";
import type { DayRow, RankedOp } from "./rank";

// A day's restarts judged by what their tabs waited: each tab's recovery
// (latency-ledger's raw `TabRecovery`, drop → every replayed read answered) is
// attributed to the restart it recovered onto, and a restart's wait is its
// slowest visible tab's. Pure.

/** A restart, as the attribution reads it. */
export interface RestartAt {
  boot: string;
  readyAt: Date;
  commit: string | null;
}

/** A tab's recovery, as the attribution reads it (latency-ledger's `StoredTabRecovery`). */
export interface RecoveryAt {
  socket: "worktree" | "central";
  droppedAt: Date;
  endedAt: Date;
  awakeMs: number;
  censored: boolean;
  excluded: boolean;
  automated: boolean | null;
}

/**
 * How long after a restart's ready instant its tabs may still drop and count
 * as its herd. The gateway swaps the successor in, and closes the old
 * backend's sockets, once its own readiness probe answers (every 100 ms, a
 * 2 s timeout): a beat after ready on a calm host (75 ms measured), seconds
 * on a loaded one — the restarts this report is for. 30 s is the replay's
 * own ceiling (resource-runtime's replay-settle); a network drop that close
 * after a restart is counted against it.
 */
export const SWAP_SLACK_MS = 30_000;
/**
 * A recovery cut at the 60 s cap before any backend answered (a crash, a cold
 * boot past a minute) is the wait for the next restart, if one became ready
 * within this long of the drop; none that soon — an outage, not a restart.
 */
export const CENSORED_REACH_MS = 10 * 60_000;

/** Index of the last restart ready at or before `ms` (-1: none). */
function lastReadyAtOrBefore(
  restarts: readonly RestartAt[],
  ms: number,
): number {
  let lo = 0;
  let hi = restarts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (restarts[mid]!.readyAt.getTime() <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * Which restart each tab recovery was a wait for: the restart that was
 * serving when the tab came back (the last ready at or before its end),
 * provided the tab dropped before that restart was ready or within
 * {@link SWAP_SLACK_MS} after — its swap, or the downtime before a cold
 * boot. A drop later in that backend's life (a network blip it recovered
 * onto the same backend from) counts for none. A recovery cut at the cap
 * with no backend new enough at its end goes to the first restart ready
 * after its drop, within {@link CENSORED_REACH_MS}.
 *
 * Only a person's wait counts: the backend's socket (central's is not a
 * restart of this backend), a tab not excluded (hidden in it, or the machine
 * slept through it) and not driven by automation (`automated` false; null — a
 * batch naming no client — is unknown, never guessed a person's).
 *
 * Instants from the tab's clock are compared with the backend's: sound for a
 * tab on the machine itself; a tab on another device (a phone through a
 * tunnel) is off by its clock's skew.
 *
 * `restarts` sorted by ready instant, oldest first; it should reach past the
 * day's edges so a recovery near midnight finds its restart.
 */
export function attributeRecoveries(
  restarts: readonly RestartAt[],
  recoveries: readonly RecoveryAt[],
): Map<string, RecoveryAt[]> {
  const out = new Map<string, RecoveryAt[]>();
  const add = (restart: RestartAt, r: RecoveryAt): void => {
    let list = out.get(restart.boot);
    if (list === undefined) out.set(restart.boot, (list = []));
    list.push(r);
  };
  for (const r of recoveries) {
    if (r.socket !== "worktree" || r.excluded || r.automated !== false)
      continue;
    const dropped = r.droppedAt.getTime();
    const serving =
      restarts[lastReadyAtOrBefore(restarts, r.endedAt.getTime())];
    if (
      serving !== undefined &&
      dropped <= serving.readyAt.getTime() + SWAP_SLACK_MS
    ) {
      add(serving, r);
      continue;
    }
    if (!r.censored) continue;
    const next = restarts[lastReadyAtOrBefore(restarts, dropped) + 1];
    if (
      next !== undefined &&
      next.readyAt.getTime() - dropped <= CENSORED_REACH_MS
    )
      add(next, r);
  }
  return out;
}

/** Nearest-rank percentile of an ascending list (non-empty). */
function percentile(sorted: readonly number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1);
  return sorted[Math.max(0, i)]!;
}

const s = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export interface RecoveryDay {
  day: string;
  /** The day's restarts (ready in it), oldest first. */
  dayRestarts: readonly RestartAt[];
  /** How many of them replayed (the day's count every report reads against). */
  replayedRestarts: number;
  /** Each restart's tab recoveries (`attributeRecoveries`). */
  byBoot: ReadonlyMap<string, readonly RecoveryAt[]>;
  /** The day's held rows (both work and queue gates). */
  rows: readonly DayRow[];
  /** Host load by minute start (epoch ms). */
  loadByMinute: ReadonlyMap<number, number>;
}

/**
 * The day's recovery report, or null when no restart's slowest visible tab
 * waited {@link RESTART_RECOVERY_SLOW_MS}: a day whose tabs all came back
 * quickly files nothing, however congested its gates looked.
 */
export function rankRecovery(
  d: RecoveryDay,
): RankedOp<RestartRecoveryPayload> | null {
  interface Measured {
    restart: RestartAt;
    tabMs: number;
    tabs: number;
    censored: boolean;
  }
  const measured: Measured[] = [];
  let tabs = 0;
  let censoredTabs = 0;
  let totalTabMs = 0;
  for (const restart of d.dayRestarts) {
    const recs = d.byBoot.get(restart.boot);
    if (recs === undefined || recs.length === 0) continue;
    let slowest = recs[0]!;
    for (const r of recs) {
      tabs += 1;
      totalTabMs += r.awakeMs;
      if (r.censored) censoredTabs += 1;
      if (r.awakeMs > slowest.awakeMs) slowest = r;
    }
    measured.push({
      restart,
      tabMs: slowest.awakeMs,
      tabs: recs.length,
      censored: slowest.censored,
    });
  }
  const slow = measured.filter((m) => m.tabMs >= RESTART_RECOVERY_SLOW_MS);
  if (slow.length === 0) return null;

  const sorted = measured.map((m) => m.tabMs).sort((a, b) => a - b);
  const slowBoots = new Set(slow.map((m) => m.restart.boot));
  const rowsByBoot = new Map<string, DayRow[]>();
  for (const r of d.rows) {
    let list = rowsByBoot.get(r.boot);
    if (list === undefined) rowsByBoot.set(r.boot, (list = []));
    list.push(r);
  }

  const loadAround = (at: Date): number | null => {
    const minute = Math.floor(at.getTime() / 60_000) * 60_000;
    const a = d.loadByMinute.get(minute);
    const b = d.loadByMinute.get(minute + 60_000);
    if (a === undefined && b === undefined) return null;
    return Math.max(a ?? 0, b ?? 0);
  };

  const slowest: SlowRestart[] = [...slow]
    .sort((x, y) => y.tabMs - x.tabMs)
    .slice(0, RESTART_RECOVERY_LISTED)
    .map((m) => {
      const held = rowsByBoot.get(m.restart.boot) ?? [];
      return {
        readyAt: m.restart.readyAt.toISOString(),
        commit: m.restart.commit,
        tabMs: Math.round(m.tabMs),
        tabs: m.tabs,
        censored: m.censored,
        load1: loadAround(m.restart.readyAt),
        gates: held
          .filter((r) => r.queued)
          .sort((x, y) => y.maxMs - x.maxMs)
          .slice(0, RESTART_RECOVERY_EVIDENCE)
          .map((r) => ({
            op: r.op,
            maxMs: Math.round(r.maxMs),
            totalMs: Math.round(r.totalMs),
            count: r.count,
          })),
        work: held
          .filter((r) => !r.queued)
          .sort((x, y) => y.totalMs - x.totalMs)
          .slice(0, RESTART_RECOVERY_EVIDENCE)
          .map((r) => ({
            source: r.source,
            op: r.op,
            totalMs: Math.round(r.totalMs),
          })),
      };
    });

  const gateAcc = new Map<
    string,
    {
      boots: Set<string>;
      slow: Set<string>;
      maxMs: number;
      totalMs: number;
    }
  >();
  for (const r of d.rows) {
    if (!r.queued) continue;
    let g = gateAcc.get(r.op);
    if (g === undefined)
      gateAcc.set(
        r.op,
        (g = { boots: new Set(), slow: new Set(), maxMs: 0, totalMs: 0 }),
      );
    g.boots.add(r.boot);
    if (slowBoots.has(r.boot)) g.slow.add(r.boot);
    g.maxMs = Math.max(g.maxMs, r.maxMs);
    g.totalMs += r.totalMs;
  }
  const gates = [...gateAcc.entries()]
    .map(([op, g]) => ({
      op,
      restarts: g.boots.size,
      slowRestarts: g.slow.size,
      maxMs: Math.round(g.maxMs),
      totalMs: Math.round(g.totalMs),
    }))
    .sort(
      (x, y) =>
        y.slowRestarts - x.slowRestarts ||
        y.maxMs - x.maxMs ||
        x.op.localeCompare(y.op),
    )
    .slice(0, RESTART_RECOVERY_DAY_GATES);

  const payload: RestartRecoveryPayload = {
    measure: "recovery",
    day: d.day,
    dayRestarts: d.replayedRestarts,
    measuredRestarts: measured.length,
    tabs,
    censoredTabs,
    totalTabMs: Math.round(totalTabMs),
    p50Ms: Math.round(percentile(sorted, 0.5)),
    p95Ms: Math.round(percentile(sorted, 0.95)),
    maxMs: Math.round(sorted[sorted.length - 1]!),
    slowBarMs: RESTART_RECOVERY_SLOW_MS,
    slowRestarts: slow.length,
    slowest,
    gates,
  };
  // The fix ledger judges a regression on the newest slow restart's code.
  const newestSlow = slow.reduce((a, b) =>
    b.restart.readyAt.getTime() > a.restart.readyAt.getTime() ? b : a,
  );
  return {
    payload,
    commit: newestSlow.restart.commit,
    message:
      `Tabs waited ${s(RESTART_RECOVERY_SLOW_MS)} or more to be live again after ${slow.length} of ` +
      `${measured.length} restarts on ${d.day} (slowest ${s(payload.maxMs)}; ` +
      `${s(payload.p50Ms)} median, ${s(payload.p95Ms)} p95 per restart)`,
  };
}
