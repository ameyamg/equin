import type { BootTaskHandle } from "@plugins/framework/plugins/web-sdk/core";

// The boot-task sequencer: runs a batch of Core.Boot tasks under one deadline
// and publishes each task's status, so App can render what boot is waiting on
// (and how it went wrong) instead of nothing.
//
// A task is never aborted. One past the deadline is marked `overdue` and keeps
// running: when the server answers late (a wedged backend restarted), it flips
// to `done` and boot continues by itself, with no reload.
//
// A task that knows its server is not answering (`BootTaskHandle`) is marked
// `unanswered` at once: held like an overdue one, shown as the server not
// answering, and never reported — a reboot behind an edge is not a page bug.
//
// An overdue task is shown at once, but its report is held: a proxy in front
// may still answer for the server, and only then does the task learn it is not
// answering (Cloudflare's 522 comes after its ~19 s connect timeout, past the
// deadline). The held report is filed when the task ends (it was slow), when
// it is still pending after OVERDUE_REPORT_HOLD_MS, or when the page is
// hidden away (`pagehide`: the visitor gave up on it); it is dropped if the
// task turns `unanswered`, or failed (that one is reported as such).

/** How long a boot task may run before it is shown as overdue. */
export const BOOT_TASK_DEADLINE_MS = 15_000;

/**
 * How long an overdue task's report is held for a proxy's answer. Cloudflare
 * answers an origin that never replies with 524 after 100 s, its longest wait;
 * past that no proxy answer is coming, so the task is stuck on its own.
 */
export const OVERDUE_REPORT_HOLD_MS = 120_000;

export interface BootTask {
  label: string;
  ifUnavailable: "block" | "continue";
  run: (task: BootTaskHandle) => Promise<void>;
}

export type BootTaskOutcome =
  | { kind: "pending" }
  | { kind: "done" }
  | { kind: "overdue" }
  // The task said its server is not answering, and waits for it.
  | { kind: "unanswered" }
  | { kind: "failed"; message: string };

export interface BootTaskStatus {
  label: string;
  ifUnavailable: "block" | "continue";
  outcome: BootTaskOutcome;
}

/** A failed or overdue task, handed to the caller once per task and outcome. */
export interface BootTaskProblem {
  task: BootTaskStatus;
  elapsedMs: number;
}

export interface BootTaskRun {
  /** Every task's status before any has settled (all `pending`). */
  initial: readonly BootTaskStatus[];
  /** Resolves once boot may proceed (see `isSettled`). Never rejects. */
  settled: Promise<void>;
  /** Proceed now, whatever is still pending, failed or overdue. */
  continueAnyway: () => void;
}

export interface RunBootTasksOptions {
  /** Every status change, as a fresh array. */
  onChange?: (tasks: readonly BootTaskStatus[]) => void;
  onProblem: (problem: BootTaskProblem) => void;
  /**
   * Whether a failed / overdue `block` task holds boot until it settles or the
   * user continues anyway. True for the eager tier (the boot screen is up);
   * false for the deferred tier, which loads behind a painted app and only
   * reports.
   */
  holdOnBlocking: boolean;
  deadlineMs?: number;
  /** Tests: OVERDUE_REPORT_HOLD_MS. */
  overdueReportHoldMs?: number;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// Boot may proceed when no task still has a claim on it: every task is done,
// and anything else is a `continue` task that failed or is overdue (or holding
// is off, so a `block` task in the same state no longer holds either).
function isSettled(tasks: readonly BootTaskStatus[], hold: boolean): boolean {
  return tasks.every((t) => {
    switch (t.outcome.kind) {
      case "done":
        return true;
      case "pending":
        return false;
      case "overdue":
      case "unanswered":
      case "failed":
        return t.ifUnavailable === "continue" || !hold;
    }
  });
}

export function runBootTasks(
  tasks: readonly BootTask[],
  opts: RunBootTasksOptions,
): BootTaskRun {
  const startedAt = performance.now();
  const initial: BootTaskStatus[] = tasks.map((t) => ({
    label: t.label,
    ifUnavailable: t.ifUnavailable,
    outcome: { kind: "pending" },
  }));
  let statuses = initial;
  let resolveSettled!: () => void;
  const settled = new Promise<void>((resolve) => {
    resolveSettled = resolve;
  });
  let done = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const finish = () => {
    if (done) return;
    done = true;
    if (timer !== null) clearTimeout(timer);
    resolveSettled();
  };

  // Overdue reports held for a proxy's answer (see the header), by task.
  const heldOverdue = new Map<
    number,
    { problem: BootTaskProblem; timer: ReturnType<typeof setTimeout> }
  >();
  const onPageHide = () => {
    for (const i of [...heldOverdue.keys()]) fileOverdue(i);
  };
  const release = (i: number) => {
    const held = heldOverdue.get(i);
    if (held === undefined) return null;
    clearTimeout(held.timer);
    heldOverdue.delete(i);
    if (heldOverdue.size === 0 && typeof window !== "undefined")
      window.removeEventListener("pagehide", onPageHide);
    return held.problem;
  };
  function fileOverdue(i: number) {
    const problem = release(i);
    if (problem !== null) opts.onProblem(problem);
  }
  const holdOverdue = (i: number) => {
    // The problem as it stood at the deadline: still pending after that long.
    const problem: BootTaskProblem = {
      task: statuses[i]!,
      elapsedMs: performance.now() - startedAt,
    };
    if (heldOverdue.size === 0 && typeof window !== "undefined")
      window.addEventListener("pagehide", onPageHide);
    heldOverdue.set(i, {
      problem,
      timer: setTimeout(
        () => fileOverdue(i),
        opts.overdueReportHoldMs ?? OVERDUE_REPORT_HOLD_MS,
      ),
    });
  };

  const update = (i: number, outcome: BootTaskOutcome) => {
    statuses = statuses.map((s, j) => (j === i ? { ...s, outcome } : s));
    switch (outcome.kind) {
      case "overdue":
        holdOverdue(i);
        break;
      case "done":
        fileOverdue(i);
        break;
      case "unanswered":
        release(i);
        break;
      case "failed":
        release(i);
        opts.onProblem({
          task: statuses[i]!,
          elapsedMs: performance.now() - startedAt,
        });
        break;
      case "pending":
        break;
    }
    if (done) return;
    opts.onChange?.(statuses);
    if (isSettled(statuses, opts.holdOnBlocking)) finish();
  };

  if (tasks.length === 0) {
    finish();
    return { initial, settled, continueAnyway: finish };
  }

  timer = setTimeout(() => {
    timer = null;
    statuses.forEach((s, i) => {
      if (s.outcome.kind === "pending") update(i, { kind: "overdue" });
    });
  }, opts.deadlineMs ?? BOOT_TASK_DEADLINE_MS);

  tasks.forEach((t, i) => {
    const handle: BootTaskHandle = {
      serverNotAnswering: () => {
        // Only a running task waits: once settled, its outcome stands.
        const now = statuses[i]!.outcome.kind;
        if (now === "pending" || now === "overdue")
          update(i, { kind: "unanswered" });
      },
    };
    // A synchronous throw from run() is a failure like any other.
    const run = (async () => await t.run(handle))();
    run.then(
      () => update(i, { kind: "done" }),
      (err: unknown) => {
        console.error(`[boot] Core.Boot task "${t.label}" failed`, err);
        update(i, { kind: "failed", message: errorMessage(err) });
      },
    );
  });

  return { initial, settled, continueAnyway: finish };
}
