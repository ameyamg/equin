/** How long a repo checkout outlives its task, and an orphan its last write. */
export const REPO_REAP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/** What the reaper knows about one directory under the repo workspaces root. */
export interface RepoDirFacts {
  /** The directory's own mtime. */
  mtimeMs: number;
  /**
   * The attempt row, or `null` when this database has none: a repo attempt
   * launched from a worktree backend lives in THAT backend's database, so a
   * missing row alone never proves the checkout is abandoned.
   */
  attempt: null | {
    /** The user has not finished with the attempt. */
    retained: boolean;
    finishedAt: Date | null;
    taskDroppedAt: Date | null;
  };
}

/**
 * Whether a repo checkout is past its time. Pure. The same rule as the
 * scratch reaper's: a week after its task was dropped or its attempt
 * finished, or — with no row here — a week untouched. Past it, the reaper
 * still keeps a checkout that holds unlanded work (`unlanded.ts`).
 */
export function repoCheckoutExpired(
  facts: RepoDirFacts,
  nowMs: number,
  graceMs: number = REPO_REAP_GRACE_MS,
): { expired: true; reason: string } | { expired: false } {
  const { attempt } = facts;
  if (!attempt) {
    return nowMs - facts.mtimeMs > graceMs
      ? { expired: true, reason: "no attempt row, untouched past the grace" }
      : { expired: false };
  }
  const ends = [
    attempt.taskDroppedAt,
    attempt.retained ? null : attempt.finishedAt,
  ].filter((d): d is Date => d !== null);
  if (ends.length === 0) return { expired: false };
  const endedAt = Math.min(...ends.map((d) => d.getTime()));
  return nowMs - endedAt > graceMs
    ? {
        expired: true,
        reason: attempt.taskDroppedAt
          ? "task dropped past the grace"
          : "attempt finished past the grace",
      }
    : { expired: false };
}
