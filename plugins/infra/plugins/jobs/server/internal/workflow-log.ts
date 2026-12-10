import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { runInBackgroundLane } from "@plugins/infra/plugins/runtime-profiler/core";
import { isNonRetryableError } from "./non-retryable";
import type { EnqueueTx, JobTaskPayload } from "./registry";
import { ctxUsedLog, type DurableCtx } from "./step-ctx";
import { _jobSteps, _jobWaits } from "./tables";

/**
 * What a failed attempt means for the two things `dispatch()` can do about it.
 * One classification, so the retry-budget collapse and the log teardown cannot
 * drift apart: `workflowDead` is a superset of `collapseBudget` by construction.
 */
export interface FailureFinality {
  /**
   * Collapse graphile's retry budget so the row dead-letters after THIS
   * attempt instead of burning the rest of `maxAttempts`.
   */
  collapseBudget: boolean;
  /**
   * No further attempt of this workflow will run, so its `_jobSteps` /
   * `_jobWaits` rows can never be legitimately replayed again.
   */
  workflowDead: boolean;
}

/**
 * Decide, from one failed attempt, whether the workflow is finished.
 *
 * The two `collapseBudget` arms are the pre-existing policy (see the long
 * comment at the call site in worker.ts): a deterministic failure, and a run
 * aborted by its own deadline from the second attempt on. `workflowDead` adds
 * the case graphile reaches on its own — a plain `Error` that exhausted
 * `maxAttempts` — which no in-process branch used to name at all.
 *
 * `attempt` and `maxAttempts` are the row's own values as fetched (graphile
 * increments `attempts` in `get_job`, so on the final attempt they are equal).
 */
export function classifyFailure(opts: {
  err: unknown;
  /** `ctx.signal` aborted, i.e. this run passed its hold class's deadline. */
  deadlineAborted: boolean;
  attempt: number;
  maxAttempts: number;
}): FailureFinality {
  const collapseBudget =
    isNonRetryableError(opts.err) ||
    (opts.deadlineAborted && opts.attempt >= 2);
  return {
    collapseBudget,
    workflowDead: collapseBudget || opts.attempt >= opts.maxAttempts,
  };
}

/** One pending wait of a suspended run, and the key of the row sure to wake it. */
export interface PendingWait {
  workflowRunId: string;
  /** `_jobWaits.wakerKey`: null for a wait only its event wakes. */
  wakerKey: string | null;
}

/**
 * The pending waits of `workflowRunIds`: runs parked on a `ctx.waitFor` /
 * `ctx.sleep`. Such a run holds no queue row — the suspend deleted it — yet
 * it is still coming while something can wake it: its waker row (the timeout
 * or sleep racer, `wakerKey`) still holds its key, or, for an unbounded wait,
 * its event may still fire. A finished or dead run's log is discarded, so a
 * pending wait never outlives its workflow. The queue decides which waker
 * still holds its key (`keysInFlight`).
 */
export async function pendingWaits(
  workflowRunIds: readonly string[],
): Promise<readonly PendingWait[]> {
  if (workflowRunIds.length === 0) return [];
  return db
    .select({
      workflowRunId: _jobWaits.workflowRunId,
      wakerKey: _jobWaits.wakerKey,
    })
    .from(_jobWaits)
    .where(
      and(
        inArray(_jobWaits.workflowRunId, [...workflowRunIds]),
        eq(_jobWaits.status, "pending"),
      ),
    );
}

/**
 * Delete one workflow run's step and wait logs. Takes the executor so the
 * caller decides which database and which transaction this lands in.
 *
 * A wait still pending here takes its one-shot event trigger with it
 * (`wait-trigger.ts`); an ended wait's went when it ended.
 */
export async function deleteWorkflowLog(
  exec: EnqueueTx,
  workflowRunId: string,
): Promise<void> {
  await exec
    .delete(_jobSteps)
    .where(eq(_jobSteps.workflowRunId, workflowRunId));
  await exec
    .delete(_jobWaits)
    .where(eq(_jobWaits.workflowRunId, workflowRunId));
}

/**
 * {@link deleteWorkflowLog} for a whole set of runs, in two statements whatever
 * the set's size — for the sweeps that remove many queue rows at once. The ids
 * travel as ONE jsonb parameter: drizzle expands a JS array into one bound
 * parameter per element, and a large dead-row backlog would otherwise run into
 * Postgres's parameter cap.
 */
export async function deleteWorkflowLogs(
  exec: EnqueueTx,
  workflowRunIds: readonly string[],
): Promise<void> {
  if (workflowRunIds.length === 0) return;
  const ids = JSON.stringify(workflowRunIds);
  await exec
    .delete(_jobSteps)
    .where(
      sql`${_jobSteps.workflowRunId} IN (SELECT jsonb_array_elements_text(${ids}::jsonb))`,
    );
  await exec
    .delete(_jobWaits)
    .where(
      sql`${_jobWaits.workflowRunId} IN (SELECT jsonb_array_elements_text(${ids}::jsonb))`,
    );
}

/**
 * Whether a run that just ended (completed, or failed for good) may have a
 * step / wait log to discard. Most runs never touch the log — a plain handler
 * calls no `ctx.step` / `ctx.waitFor` / `ctx.sleep` — and paid the log's
 * DELETEs on every run anyway (8,850 runs against 98 step writes on main in
 * 16 min, 2026-12-10).
 *
 * The log is provably empty only when this row OWNS its run id (no baked
 * `workflowRunId`: not a keyed dedup, whose id the key's other runs share, and
 * not a resume row) and this is its first attempt (an earlier attempt, or a
 * reclaimed run, may have written steps) and the handler never reached the
 * log in this dispatch (`ctxUsedLog`). Every other run discards as before.
 *
 * Known gap, a leak and never a wrong replay: graphile resets `attempts` to 0
 * when an enqueue or tick folds into a pending row (and Debug → Queue's retry
 * does too). A singleton row whose failed attempt wrote steps, folded during
 * its retry backoff, is attempt 1 again; a replay reaches the same first
 * `ctx.step` and discards, but if the folded payload takes a branch that never
 * calls `ctx.*`, that run's steps stay behind. Not hit on main so far; the
 * per-run DELETEs it would take to close it are the cost this skip removes.
 */
export function runMayHaveLog(run: {
  payload: Pick<JobTaskPayload, "workflowRunId">;
  attempt: number;
  /** `ctxUsedLog` of the dispatch's ctx. */
  usedLog: boolean;
}): boolean {
  return (
    run.payload.workflowRunId !== undefined || run.attempt > 1 || run.usedLog
  );
}

/**
 * The end of a run's log: {@link discardWorkflowLog} of its run id, skipped
 * when the run provably wrote none ({@link runMayHaveLog}). What a queue's
 * dispatch calls once a workflow is over (completed, or dead).
 */
export async function discardRunLog(run: {
  payload: Pick<JobTaskPayload, "workflowRunId">;
  attempt: number;
  ctx: DurableCtx;
}): Promise<void> {
  if (!runMayHaveLog({ ...run, usedLog: ctxUsedLog(run.ctx) })) return;
  await discardWorkflowLog(run.ctx.workflowRunId);
}

/**
 * `deleteWorkflowLog` against the worktree database, on the terms a finished
 * dispatch needs: it never throws, and its DB work is declared background.
 *
 * Cleanup failures are logged, NOT rethrown. The dispatch that calls this has
 * already settled — succeeded, or failed for a reason graphile is about to
 * record — and rethrowing here would replace that outcome with a complaint
 * about dead-row cleanup. The leaked rows are bounded (one workflow's worth).
 *
 * Declared background deliberately: the `job` entry span wraps only
 * `job.run()`, so these deletes would otherwise land with no ambient entry, be
 * classified context-less, and take connections reserved for human-blocking
 * work to clean up after background work. Both awaits stay inside the lane
 * scope so their pool connections are acquired under the declaration. See
 * research/2026-07-09-global-interactive-lane-origin-based-db-gating.md.
 */
export async function discardWorkflowLog(workflowRunId: string): Promise<void> {
  await discardWorkflowLogs([workflowRunId]);
}

/**
 * {@link discardWorkflowLog} for a set of runs, on the same never-throw,
 * background-lane terms — for a sweep that has already removed the queue rows
 * and must not have its own outcome replaced by a cleanup complaint.
 * `database` is the worktree database in production; a test hands it a
 * throwaway one.
 */
export async function discardWorkflowLogs(
  workflowRunIds: readonly string[],
  database: EnqueueTx = db,
): Promise<void> {
  if (workflowRunIds.length === 0) return;
  try {
    await runInBackgroundLane(() =>
      deleteWorkflowLogs(database, workflowRunIds),
    );
    // eslint-disable-next-line promise-safety/no-bare-catch
  } catch (err) {
    console.warn(
      `[jobs] cleanup of step/wait logs failed for ${workflowRunIds.length} workflow(s), first ${workflowRunIds[0]}`,
      err,
    );
  }
}
