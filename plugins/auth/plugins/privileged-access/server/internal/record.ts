import { sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import type { MainWriteWatchEvent } from "../../core";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { _mainWriteWatch } from "./tables";
import { watchRow } from "./watch-row";

/** Count one event into its row: insert it, or bump count / last seen / last path. */
export async function recordMainWrite(
  event: MainWriteWatchEvent,
): Promise<void> {
  const row = watchRow(event);
  await db
    .insert(_mainWriteWatch)
    .values(row)
    .onConflictDoUpdate({
      target: _mainWriteWatch.key,
      set: {
        count: sql`${_mainWriteWatch.count} + 1`,
        lastSeenAt: sql`greatest(${_mainWriteWatch.lastSeenAt}, excluded.last_seen_at)`,
        // The path of the newest event, as lastSeenAt is (a held event can
        // be replayed after a newer one).
        lastPath: sql`case when excluded.last_seen_at >= ${_mainWriteWatch.lastSeenAt} then excluded.last_path else ${_mainWriteWatch.lastPath} end`,
      },
    });
}

/**
 * The handler of `mainWriteWatchSink` (infra/endpoints): main's backend
 * emits each watched write to it on the request path, so it only
 * starts the write: the upsert runs detached, and a failure is not caught —
 * it surfaces as an unhandled rejection, which the process crash listeners
 * file as a report, while the user's write goes on untouched.
 */
export function recordMainWriteDetached(event: MainWriteWatchEvent): void {
  void runTracked("privileged-access.main-write-watch", () =>
    recordMainWrite(event),
  );
}
