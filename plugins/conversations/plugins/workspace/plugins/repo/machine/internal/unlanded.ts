import { gitIn, gitOut, MAIN_BRANCH } from "./git";

/** What of a repo checkout's work is not on its project's `main` yet. */
export type Unlanded =
  | { kind: "none" }
  | {
      kind: "unlanded";
      /** `git status --porcelain` lines: uncommitted changes and untracked files (ignored ones are not work). */
      uncommitted: string[];
      /** Commits on the checkout's branch that `main` does not have. */
      ahead: number;
    };

/**
 * Whether a repo checkout holds work its project's `main` does not: an
 * uncommitted or untracked change, or a commit `main` lacks. A landed
 * checkout reads `none` — `land` fast-forwards `main` to the branch's commit.
 * Read by the exit gate (an agent may not close over unlanded work) and the
 * reaper (a checkout holding some is kept).
 */
export async function readUnlanded(
  checkout: string,
  signal?: AbortSignal,
): Promise<Unlanded> {
  // Untrimmed: a porcelain line starts with its status columns, the first
  // of which is a space for a change only in the working tree (` M a.txt`).
  const status = await gitIn(checkout, ["status", "--porcelain"], signal);
  if (status.timedOut || status.exitCode !== 0)
    throw new Error(
      `git status --porcelain in ${checkout} failed (${status.ended}): ${status.stderr.trim() || "<no stderr>"}`,
    );
  const ahead = Number(
    await gitOut(
      checkout,
      ["rev-list", "--count", `${MAIN_BRANCH}..HEAD`],
      signal,
    ),
  );
  if (!Number.isInteger(ahead)) {
    throw new Error(`git rev-list --count in ${checkout} printed no count`);
  }
  const uncommitted = status.stdout.split("\n").filter((l) => l !== "");
  if (uncommitted.length === 0 && ahead === 0) return { kind: "none" };
  return { kind: "unlanded", uncommitted, ahead };
}

/** An unlanded checkout in words, for a refusal or a log line. */
export function describeUnlanded(
  u: Extract<Unlanded, { kind: "unlanded" }>,
): string {
  const parts: string[] = [];
  if (u.uncommitted.length > 0) {
    const shown = u.uncommitted.slice(0, 20).join("\n");
    const more =
      u.uncommitted.length > 20
        ? `\n… and ${u.uncommitted.length - 20} more`
        : "";
    parts.push(
      `${u.uncommitted.length} uncommitted change(s):\n${shown}${more}`,
    );
  }
  if (u.ahead > 0) {
    parts.push(`${u.ahead} commit(s) not on ${MAIN_BRANCH}`);
  }
  return parts.join("\n");
}
