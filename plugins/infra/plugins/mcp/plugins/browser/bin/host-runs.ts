import { randomUUID } from "node:crypto";

/**
 * Host runs: work a backend STARTS on the host and then only waits on, so the
 * work and its outcome outlive the backend that asked for it. A backend is
 * swapped out on every push to main; a call that waited inside its request
 * would hold the old backend's drain, then be cut with its answer lost
 * (report-1795631244-jxa565: a before / after capture, 2 min of page waits,
 * held a main switch 30 s on 2026-12-15). With a run, the new backend joins
 * the same run by id (`infra/mcp`'s `Mcp.runTool`).
 *
 * A run is keyed to its conversation: another conversation's id reads as
 * unknown. Its outcome is kept {@link KEEP_ENDED_MS} after it ended — enough
 * for a resuming call, bounded so outcomes nobody fetches do not pile up — and
 * every run is dropped with the host (a resume then reads unknown): its idle
 * exit (5 min after its last session closed — a session closes 10 idle
 * minutes after its last call began) and an upgrade by main (a push that
 * changes the host's code) both take in-flight and unfetched runs with them.
 */

/** How long an ended run's outcome stays for a resuming call. */
const KEEP_ENDED_MS = 15 * 60_000;
/**
 * How long it stays once a wait was answered with it: long enough for a wait
 * whose answer was lost on the way (its backend stopped) to be resumed, short
 * enough that delivered outcomes — a recorded browser call carries its
 * screenshot, a capture two — do not pile up in the host for 15 minutes.
 */
const KEEP_DELIVERED_MS = 60_000;

export type HostRunOutcome<T> =
  { ok: true; value: T } | { ok: false; error: string };

interface HostRun<T> {
  conversationId: string;
  /** Handed back with the outcome, never read here: what the caller needs to finish. */
  caller: unknown;
  startedAt: number;
  /** Where the work stands, in words (`setPhase`). */
  phase: string;
  outcome: HostRunOutcome<T> | null;
  ended: Promise<HostRunOutcome<T>>;
  /** Drops the ended run from `runs` (armed when it ended). */
  drop: ReturnType<typeof setTimeout> | null;
}

const runs = new Map<string, HostRun<unknown>>();

/**
 * Start `work` as a run of `conversationId`'s and answer its id at once. The
 * work's own failure (an `Error`) is the run's outcome; anything else thrown
 * is a bug and is rethrown to the host's error record by `onBug`.
 */
export function startHostRun<T>(opts: {
  prefix: string;
  conversationId: string;
  caller: unknown;
  phase: string;
  work: (setPhase: (phase: string) => void) => Promise<T>;
  onBug: (err: unknown) => void;
}): string {
  const id = `${opts.prefix}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  let settle!: (outcome: HostRunOutcome<T>) => void;
  const run: HostRun<T> = {
    conversationId: opts.conversationId,
    caller: opts.caller,
    startedAt: Date.now(),
    phase: opts.phase,
    outcome: null,
    drop: null,
    ended: new Promise((resolve) => {
      settle = resolve;
    }),
  };
  runs.set(id, run as HostRun<unknown>);
  // Started once the run is listed, so the work may set its phase at once.
  Promise.resolve()
    .then(() =>
      opts.work((phase) => {
        run.phase = phase;
      }),
    )
    .then(
      (value): HostRunOutcome<T> => ({ ok: true, value }),
      (err: unknown): HostRunOutcome<T> => {
        if (err instanceof Error) return { ok: false, error: err.message };
        opts.onBug(err);
        return { ok: false, error: `host bug: ${String(err)}` };
      },
    )
    .then((outcome) => {
      run.outcome = outcome;
      run.drop = dropAfter(id, KEEP_ENDED_MS);
      settle(outcome);
    }, opts.onBug);
  return id;
}
/** Where a run stands, or `null` when this conversation has no such run. */
export function peekHostRun(
  id: string,
  conversationId: string,
): { startedAt: number; phase: string; ended: boolean } | null {
  const run = runs.get(id);
  if (run === undefined || run.conversationId !== conversationId) return null;
  return {
    startedAt: run.startedAt,
    phase: run.phase,
    ended: run.outcome !== null,
  };
}

/**
 * Wait for a run's outcome — or until `signal` aborts (the backend stopped
 * waiting: its call answered "still running"), then `aborted`. Never cancels
 * the run. `null` when this conversation has no such run.
 */
export async function awaitHostRun<T>(
  id: string,
  conversationId: string,
  signal: AbortSignal,
): Promise<
  | { kind: "ended"; outcome: HostRunOutcome<T>; caller: unknown }
  | { kind: "aborted" }
  | null
> {
  const run = runs.get(id) as HostRun<T> | undefined;
  if (run === undefined || run.conversationId !== conversationId) return null;
  if (run.outcome === null) {
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<"aborted">((resolve) => {
      onAbort = () => resolve("aborted");
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      if ((await Promise.race([run.ended, aborted])) === "aborted")
        return { kind: "aborted" };
    } finally {
      if (onAbort) signal.removeEventListener("abort", onAbort);
    }
  }
  const outcome = await run.ended;
  // Delivered: kept only briefly from here — unless the waiter already left
  // (the run ended as its backend retired): nobody reads this answer, so the
  // resuming call must still find it.
  if (!signal.aborted) {
    if (run.drop !== null) clearTimeout(run.drop);
    run.drop = dropAfter(id, KEEP_DELIVERED_MS);
  }
  return { kind: "ended", outcome, caller: run.caller };
}

function dropAfter(id: string, ms: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => runs.delete(id), ms);
  timer.unref();
  return timer;
}
