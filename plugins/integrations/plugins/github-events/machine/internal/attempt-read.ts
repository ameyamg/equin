import type { GitHubJobPayload, GitHubRunPayload } from "./events";

/** The waits between reads of a run attempt GitHub does not serve yet. */
export const ATTEMPT_READ_WAITS_MS = [1_000, 2_000, 4_000] as const;

/**
 * GitHub's answer to one attempt read: the run, or not served yet — a 404, or
 * a `null` body. Both were met on a just-created run's first job delivery
 * (2026-12-08: a 404 2 s after equinai/pg-client-embedded's run was created,
 * `null` 1 s after equinai/pgbouncer-embedded's): the job is announced before
 * its run's attempt is readable.
 */
export type AttemptAnswer =
  { kind: "found"; value: GitHubRunPayload | null } | { kind: "not-found" };

export type AttemptRead =
  | { kind: "read"; run: GitHubRunPayload }
  | { kind: "not-readable-yet"; tries: number };

/**
 * Read a run attempt, waiting out GitHub's own consistency: a not-served
 * answer is read again after each of `waits` (a bound around a third party,
 * ~7 s in all), then reported as `not-readable-yet` — a state, never a
 * crash. Any other failure throws.
 */
export async function readRunAttempt(
  read: () => Promise<AttemptAnswer>,
  wait: (ms: number) => Promise<void>,
  waits: readonly number[] = ATTEMPT_READ_WAITS_MS,
): Promise<AttemptRead> {
  for (let i = 0; ; i++) {
    const answer = await read();
    if (answer.kind === "found" && answer.value !== null)
      return { kind: "read", run: answer.value };
    if (i === waits.length) return { kind: "not-readable-yet", tries: i + 1 };
    await wait(waits[i]!);
  }
}

/**
 * Who reads a run whose attempt GitHub still did not serve. A job not
 * completed yet is not its run's last word: GitHub delivers every job's
 * `completed` (and `in_progress`) event later, each followed to the same run
 * again. A completed job may be the last delivery of its run, so the repo
 * owes a catch-up (`./owed-work`: run now, again at the next connect or wake
 * until one succeeds), which re-reads the workflow's newest runs.
 */
export function unreadableRunReader(
  job: Pick<GitHubJobPayload, "status">,
): "next-delivery" | "catch-up" {
  return job.status === "completed" ? "catch-up" : "next-delivery";
}
