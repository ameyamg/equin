import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { activeClaudeAccountId } from "@plugins/infra/plugins/claude-cli/plugins/accounts/server";
import {
  ClaudeInterruptedError,
  ClaudeUsageLimitError,
  type ClaudeInterruption,
} from "@plugins/infra/plugins/claude-cli/server";
import type { JobCtx } from "@plugins/infra/plugins/jobs/server";
import {
  AUTO_RESUME_MARGIN_MS,
  limitReached,
  type ClaudeUsageRefresh,
} from "../../core";
import { claudeQuotaAvailable } from "../../server";
import { readClaudeUsage } from "./claude-usage";
import { refreshClaudeUsageNow } from "./usage-probe";

// A background job's Claude call, held while the account it runs on is at its
// usage limit: the run WAITS (`ctx.waitFor` — a durable wait that frees its
// worker slot) for quota to be back — the `claude.quota-available` event,
// which the quota watch fires on any reading that shows room (an early lift,
// an account switch, a new login), or the limit's reset at the latest —
// instead of calling, failing and retrying into dead-letters and reports. A
// fixed sleep to the reset left every held job asleep for 9 hours after
// quota came back (main, 2026-12-03). The account's
// limits are the ones its agents report (runtime-sdk.claude-usage), so a limit
// the app already knows costs no call at all; one it learns from the call
// itself is read on demand (`get_usage`, no model call) and waited out alike.
//
// A call cut by the machine or by this backend's stop (ClaudeInterruptedError:
// it slept, the API was unreachable, the backend is being stopped) is the
// same kind of state, with no event to wait for: the run sleeps
// (`ctx.sleep`, durable — it frees the slot, and a stopping backend's run
// resumes on the next one) and calls again, a bounded number of times.
// Before (2026-12-08 → 15): each of these was filed as a crash and the job
// kept its fallback (a task with no short title, an unclassified
// conversation).

/** The run's waits before calling again after an interruption, in order; past the last, the interruption is thrown. */
export const INTERRUPTED_WAITS_MS: Readonly<
  Record<ClaudeInterruption, readonly number[]>
> = {
  // The machine is back when the run is (it slept), or soon (the network
  // rejoins: 2 min after the 2026-12-15 wake).
  "machine-slept": [2 * 60_000, 8 * 60_000],
  "api-unreachable": [2 * 60_000, 8 * 60_000],
  // The next backend is up by the time the run resumes: its rows are
  // picked up once it serves.
  "backend-stopping": [0, 2 * 60_000],
};

/** What a held call needs of its job's run: its durable waits. */
export type ClaudeCallHold = Pick<JobCtx, "waitFor" | "sleep">;

/**
 * Run `call` (one one-shot Claude call on the active account — `runClaudePrint`
 * / `runClaudeReadOnly`) inside a job, waiting out the account's usage limit
 * and an interrupted call:
 *
 * - its limit is known reached → wait for quota (bounded by the reset), then
 *   look again;
 * - the call fails with {@link ClaudeUsageLimitError} → re-read that account's
 *   limits; a window now reads full → wait the same way and call again;
 *   none does → {@link UnplacedClaudeLimitError} is thrown: a limit the app
 *   cannot place is a fault, and fails the run loudly (it is no
 *   `ClaudeCliError`, so a caller that shrugs off a failed generation does not
 *   absorb it);
 * - the call fails with {@link ClaudeInterruptedError} → sleep the next of
 *   {@link INTERRUPTED_WAITS_MS} (the run resumes from the top and calls
 *   again); once every wait was taken the interruption is thrown (a `ClaudeCliError`: the machine stayed away, which
 *   is no fault of the caller's).
 *
 * Every other failure is thrown as it came.
 */
export function heldAtClaudeLimit<T>(
  ctx: ClaudeCallHold,
  call: () => Promise<T>,
): Promise<T> {
  return holdAtLimit(ctx, call, accountLimits);
}

/** Where {@link holdAtLimit} reads an account's limits — swapped in tests. */
export interface LimitReader {
  /** `accountId`'s limit reached now (the active account's by default), as last reported. */
  known(accountId?: string): Promise<{ resetsAt: number } | null>;
  /** `err`'s account's limits read now (and recorded for every reader). */
  readNow(err: ClaudeUsageLimitError): Promise<ClaudeUsageRefresh>;
}

const accountLimits: LimitReader = {
  async known(accountId) {
    const id = accountId ?? (await activeClaudeAccountId());
    return limitReached((await readClaudeUsage()).byAccount[id], Date.now());
  },
  readNow: (err) => refreshClaudeUsageNow(err.accountId),
};

export async function holdAtLimit<T>(
  ctx: ClaudeCallHold,
  call: () => Promise<T>,
  limits: LimitReader,
): Promise<T> {
  // `accountId`: whose reading decided the wait — the recheck reads that
  // same one, so a limit just recorded for the call's account never reads
  // as room (a loop calling into the same limit again and again).
  const waitForQuota = (resetsAt: number, accountId?: string) =>
    ctx.waitFor(claudeQuotaAvailable, {
      timeoutMs: untilReset(resetsAt),
      // Quota may be back already (a reading between ours and the arm).
      settled: {
        recheck: async () => (await limits.known(accountId)) === null,
      },
    });
  for (;;) {
    const known = await limits.known();
    if (known) {
      await waitForQuota(known.resetsAt);
      continue;
    }
    try {
      return await call();
    } catch (err) {
      if (err instanceof ClaudeInterruptedError) {
        // Sleeps are positional: one an earlier dispatch of this run already
        // took returns at once on replay, and the first not taken suspends
        // the run. So walking the waits makes exactly one call per dispatch,
        // each after a real wait — never two back to back.
        for (const wait of INTERRUPTED_WAITS_MS[err.interruption])
          await ctx.sleep(wait);
        // Every wait already taken: the machine stayed away.
        throw err;
      }
      if (!(err instanceof ClaudeUsageLimitError)) throw err;
      const read = await limits.readNow(err);
      const reached =
        read.kind === "read" ? limitReached(read.usage, Date.now()) : null;
      if (!reached) throw new UnplacedClaudeLimitError(err, read);
      // The read rewrote the account's usage file, so every other held call
      // sees the limit before it calls.
      await waitForQuota(reached.resetsAt, err.accountId);
    }
  }
}

/** The call hit a usage limit that the account's own limits do not show. */
export class UnplacedClaudeLimitError extends Error {
  constructor(cause: ClaudeUsageLimitError, read: ClaudeUsageRefresh) {
    super(
      `Claude account "${cause.accountId}" answered a usage limit, but its limits read just after show none reached (${read.kind === "read" ? "no window full" : read.reason}): ${cause.message}`,
      { cause },
    );
    this.name = "UnplacedClaudeLimitError";
  }
}

/** The wait's bound: past the reset by the margin auto-resume waits too. */
function untilReset(resetsAt: number): number {
  return Math.max(0, resetsAt + AUTO_RESUME_MARGIN_MS - wallNow("external"));
}
