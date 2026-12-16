import { z } from "zod";

/**
 * The lingering-pass report kind, spelled once (see `CHECK_PASS_HUNG_KIND`):
 * a `./equin check` process that printed its verdict and then did not exit,
 * because something it started still holds its event loop open — a timer, a
 * worker, a watcher. Its own kind, not a hang: the verdict was delivered and
 * the pass finished; what is wrong is a handle nobody released.
 *
 * 2026-12-16 (task-1797423332-rzw2rp): a build's check child printed
 * "done — all ok", then sat 2 h at 0% CPU (main thread parked in kevent64, no
 * child, no pipe, no socket, no lock fd open) until the agent killed it. Bun
 * cannot list a process's live handles (`process.getActiveResourcesInfo()`
 * answers `[]`), so the check command bounds its own end and files this,
 * naming what JSC still holds.
 */
export const CHECK_PASS_LINGERED_KIND = "check-pass-lingered";

/**
 * How long, in awake time, a check process may stay alive after its verdict
 * before it is judged to linger. A healthy process exits within ~0.5 s of its
 * `done` line (35 builds' check children, 2026-12-16); a minute is two orders
 * of magnitude over that, and short beside what waits on it (a build, a push).
 */
export const LINGER_BOUND_MS = 60_000;

const HeapSnapshotReadSchema = z.discriminatedUnion("read", [
  z.object({
    read: z.literal(true),
    /**
     * The callback each live `Timeout` holds (its function name, `anonymous`
     * when it has none), most frequent first. A cleared timer the collector
     * has not reclaimed yet is listed too: it is a lead, not a proof.
     */
    timerCallbacks: z.array(z.object({ name: z.string(), count: z.number() })),
  }),
  z.object({ read: z.literal(false), reason: z.string() }),
]);

export const CheckPassLingeredPayloadSchema = z.object({
  /** The checkout the pass was checking. */
  worktree: z.string(),
  runId: z.string(),
  pid: z.number().int(),
  /** The run's transcript (`check-<runId>.log`; a joiner's: its leader's). */
  transcript: z.string(),
  /** Awake time from the verdict to the bound firing. */
  lingeredMs: z.number(),
  /**
   * JSC's live objects of every handle-like type (timers, workers, ports,
   * subprocesses, sockets, watchers, servers), after a full collection, by
   * type name — what can hold the event loop open.
   */
  liveHandles: z.array(z.object({ type: z.string(), count: z.number() })),
  heap: HeapSnapshotReadSchema,
});
export type CheckPassLingeredPayload = z.infer<
  typeof CheckPassLingeredPayloadSchema
>;

/**
 * One row: the leak is one bug however many runs show it — the row's count
 * and each latest example (the live handles, the timer callbacks) say whether
 * it recurs, and what it is.
 */
export function checkPassLingeredFingerprint(
  _d: CheckPassLingeredPayload,
): string {
  return CHECK_PASS_LINGERED_KIND;
}

/**
 * `check pass in att-… did not exit 60 s after its passing verdict — live:
 * Timeout ×3, Worker ×5; ended by its exit bound`.
 */
export function checkPassLingeredMessage(d: CheckPassLingeredPayload): string {
  const live =
    d.liveHandles.length > 0
      ? d.liveHandles.map((h) => `${h.type} ×${h.count}`).join(", ")
      : "no handle-like object alive";
  return (
    `check pass in ${d.worktree} did not exit ${Math.round(d.lingeredMs / 1000)} s ` +
    `after its passing verdict — live: ${live}; ended by its exit bound`
  );
}
