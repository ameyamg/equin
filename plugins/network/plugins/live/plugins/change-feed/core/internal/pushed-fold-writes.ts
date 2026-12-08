import { defineReportSink } from "@plugins/primitives/plugins/report-sink/core";

// The write-rate watch over the exposures folded into PUSHED sets — an `all`
// set or a preloaded window, whose every row write is a diff to every client
// (`network/live`'s `foldsExposure`). An exposure is cold unless it declares
// `exposes.writeHot`, so a pushed set folds it; whether it IS cold is a fact
// about production no declaration can prove. So the serve registers each such
// fold (`watchPushedFold`), the change feed notes every write it routes
// (`notePushedFoldWrite`), and a watched side table written more than
// `PUSHED_FOLD_WRITE_BUDGET` times in `PUSHED_FOLD_WINDOW_MS` is reported.
//
// No flaw: the write rate is a runtime fact; the declaration it checks
// (`writeHot`) is the API, and this is how a wrong one is found.

/** Writes of one watched side table, in one window, past which it is reported. */
export const PUSHED_FOLD_WRITE_BUDGET = 30;
/** The sliding window the budget counts over (10 minutes). */
export const PUSHED_FOLD_WINDOW_MS = 10 * 60_000;

/** A side table folded into pushed sets, written past its budget. */
export interface PushedFoldWriteHot {
  /** The exposure's side table (its slice, `<parent>_ext_<name>`). */
  table: string;
  /** The pushed collections folding it, by key. */
  collections: readonly string[];
  /** The budget it passed: more than this many routed writes in the window. */
  budget: number;
  /** The window, in ms. */
  windowMs: number;
}

/**
 * Where a cold exposure written often is reported: a primitive cannot import
 * `reports`, so `reports/pushed-fold-writes` drains it.
 */
export const pushedFoldWriteHotSink = defineReportSink<PushedFoldWriteHot>(
  "network/plugins/live/plugins/change-feed:pushedFoldWriteHotSink",
);

interface Watch {
  readonly collections: Set<string>;
  /** Write instants inside the window, oldest first (at most budget + 1). */
  writes: number[];
  /** When it was last reported: once per window. */
  reportedAt: number | null;
}

const watches = new Map<string, Watch>();

/**
 * Watch a side table a pushed collection folds — called by the serve once per
 * fold of a collection pushing every write (`exposureFolds`).
 */
export function watchPushedFold(fold: {
  table: string;
  collection: string;
}): void {
  let watch = watches.get(fold.table);
  if (watch === undefined) {
    watch = { collections: new Set(), writes: [], reportedAt: null };
    watches.set(fold.table, watch);
  }
  watch.collections.add(fold.collection);
}

/**
 * Note one routed write to `table` at `at` (ms): a no-op for a table no
 * pushed set folds. Reports once per window past the budget.
 */
export function notePushedFoldWrite(table: string, at: number): void {
  const watch = watches.get(table);
  if (watch === undefined) return;
  const since = at - PUSHED_FOLD_WINDOW_MS;
  const writes = watch.writes.filter((t) => t > since);
  writes.push(at);
  // Only whether the window passed the budget matters: hold no more.
  watch.writes =
    writes.length > PUSHED_FOLD_WRITE_BUDGET + 1
      ? writes.slice(-(PUSHED_FOLD_WRITE_BUDGET + 1))
      : writes;
  if (watch.writes.length <= PUSHED_FOLD_WRITE_BUDGET) return;
  if (watch.reportedAt !== null && watch.reportedAt > since) return;
  watch.reportedAt = at;
  pushedFoldWriteHotSink.emit({
    table,
    collections: [...watch.collections].sort(),
    budget: PUSHED_FOLD_WRITE_BUDGET,
    windowMs: PUSHED_FOLD_WINDOW_MS,
  });
}

/** Test seam: forget every watch. */
export function resetPushedFoldWatches(): void {
  watches.clear();
}
