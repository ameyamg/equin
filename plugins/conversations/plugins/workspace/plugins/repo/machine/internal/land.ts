import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { waitForFlock } from "@plugins/packages/plugins/flock/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { attemptBranchName } from "@plugins/infra/plugins/worktree/core";
import {
  ATTEMPT_TRAILER,
  CONVERSATION_TRAILER,
  trailerArg,
} from "@plugins/infra/plugins/git/plugins/commit-trailers/core";
import { gitIn, gitOut, MAIN_BRANCH } from "./git";
import { PROJECT_FILE, readProjectFile } from "./project-file";

/**
 * How long a project's declared check may run before the land is refused.
 * A bound, not a latency target: the check is the repository's own (a
 * headless engine import and a test suite), outside this app's control.
 */
export const LAND_CHECK_TIMEOUT_MS = 20 * 60_000;

/** The most of a failing command's output a refusal quotes (its tail). */
const OUTPUT_TAIL_CHARS = 6_000;

export interface LandRequest {
  /** The attempt's checkout (a worktree of the project, on `claude-web/<attemptId>`). */
  checkout: string;
  /** The project's own checkout — the one whose `main` the land fast-forwards. */
  projectPath: string;
  /** The commit message (its first line the subject). */
  message: string;
  conversationId: string;
  attemptId: string;
  /** The project's land lock (one per project, host-wide). */
  lockFile: string;
  checkTimeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * What a land did. A refusal is the agent's to act on (resolve a conflict,
 * fix the check, ask the user to clean the project's checkout) — every one
 * names why; nothing is ever half-landed.
 */
export type LandOutcome =
  | { kind: "landed"; sha: string; subject: string }
  | { kind: "refused"; reason: string };

const refused = (reason: string): LandOutcome => ({ kind: "refused", reason });

/**
 * Land an attempt's work on its project's `main`, as ONE commit, under the
 * project's host-wide land lock:
 *
 * 1. stage everything in the checkout and squash it with the branch's own
 *    commits into one commit on the branch's merge-base with `main`
 *    (`message` + the conversation / attempt trailers) — refused when there
 *    is no change;
 * 2. rebase it onto `main` — a conflict aborts the rebase (the squashed
 *    commit stays on the branch) and is returned;
 * 3. run the check `.equin/project.json` declares, from the checkout, then
 *    stage what it wrote (gitignored files stay out) and amend the squashed
 *    commit with it — the tree the check verified is the tree that lands;
 * 4. refuse unless the project's checkout is on `main` with no uncommitted
 *    change to a tracked file, then `git merge --ff-only` it to the commit.
 *
 * Squashing before the rebase (the design said after) replays one commit
 * instead of many: one conflict to resolve at most, and the same result.
 */
export async function land(req: LandRequest): Promise<LandOutcome> {
  await mkdir(dirname(req.lockFile), { recursive: true });
  const lock = await waitForFlock(req.lockFile, { signal: req.signal });
  try {
    return await landHeld(req);
  } finally {
    await lock.release();
  }
}

async function landHeld(req: LandRequest): Promise<LandOutcome> {
  const { checkout, projectPath, signal } = req;
  const branch = attemptBranchName(req.attemptId);
  const head = await gitIn(
    checkout,
    ["symbolic-ref", "--short", "HEAD"],
    signal,
  );
  if (head.exitCode !== 0 || head.stdout.trim() !== branch) {
    return refused(
      `The checkout ${checkout} is not on its branch ${branch} (${head.exitCode === 0 ? `on ${head.stdout.trim()}` : "detached HEAD — a rebase or merge in progress?"}). Finish or abort what is in progress, switch back to ${branch}, then land again.`,
    );
  }

  // 1. One commit holding everything, on the merge-base.
  await gitOut(checkout, ["add", "-A"], signal);
  const base = await gitOut(
    checkout,
    ["merge-base", MAIN_BRANCH, "HEAD"],
    signal,
  );
  await gitOut(checkout, ["reset", "--soft", base], signal);
  const staged = await gitIn(checkout, ["diff", "--cached", "--quiet"], signal);
  if (staged.exitCode === 0) {
    return refused(
      `Nothing to land: the checkout has no change against ${MAIN_BRANCH}.`,
    );
  }
  if (staged.exitCode !== 1) {
    throw new Error(
      `git diff --cached --quiet in ${checkout} failed (${staged.ended}): ${staged.stderr.trim()}`,
    );
  }
  await gitOut(
    checkout,
    [
      "commit",
      "--quiet",
      "-m",
      req.message,
      "--trailer",
      trailerArg(CONVERSATION_TRAILER, req.conversationId),
      "--trailer",
      trailerArg(ATTEMPT_TRAILER, req.attemptId),
    ],
    signal,
  );

  // 2. Onto main.
  const rebase = await gitIn(checkout, ["rebase", MAIN_BRANCH], signal);
  if (rebase.exitCode !== 0) {
    const conflicts = await gitIn(
      checkout,
      ["diff", "--name-only", "--diff-filter=U"],
      signal,
    );
    await gitOut(checkout, ["rebase", "--abort"], signal);
    const files = conflicts.stdout.trim();
    return refused(
      `Rebasing onto ${MAIN_BRANCH} conflicts${files ? ` in:\n${files}` : `: ${tail(rebase.stderr || rebase.stdout)}`}\n\nThe rebase was aborted; your work is the one commit on ${branch}. Run \`git rebase ${MAIN_BRANCH}\` in the checkout, resolve the conflicts, \`git rebase --continue\`, then land again.`,
    );
  }
  const rebased = await gitOut(checkout, ["rev-parse", "HEAD"], signal);
  const mainSha = await gitOut(checkout, ["rev-parse", MAIN_BRANCH], signal);
  if (rebased === mainSha) {
    return refused(
      `Nothing to land: once rebased, the change is already on ${MAIN_BRANCH}.`,
    );
  }

  // 3. The project's declared check.
  const projectFile = await readProjectFile(checkout);
  if (projectFile.kind === "missing") {
    return refused(
      `The repository declares no check: add ${PROJECT_FILE} (\`{ "check": "<command>" }\`, run from the checkout's root) so a change is checked before it lands.`,
    );
  }
  if (projectFile.kind === "invalid") {
    return refused(`${PROJECT_FILE} is invalid: ${projectFile.reason}`);
  }
  const check = await spawnCaptured(["/bin/sh", "-c", projectFile.file.check], {
    cwd: checkout,
    timeoutMs: req.checkTimeoutMs ?? LAND_CHECK_TIMEOUT_MS,
    ...(signal ? { signal } : {}),
    mergeStderr: true,
    wait: { layer: "repo:land-check" },
  });
  if (check.timedOut || check.exitCode !== 0) {
    return refused(
      `The check (\`${projectFile.file.check}\`) failed (${check.ended}); nothing landed. Its output (tail):\n${tail(check.stdout)}`,
    );
  }

  // 3b. The tree the check verified is the tree that lands: what the check
  // wrote (a Godot import's `.uid` for a new script, a regenerated lockfile)
  // is folded into the squashed commit — gitignored files stay out — so the
  // checkout is clean once landed and `main` holds what was checked.
  await gitOut(checkout, ["add", "-A"], signal);
  const written = await gitIn(
    checkout,
    ["diff", "--cached", "--quiet"],
    signal,
  );
  if (written.exitCode === 1) {
    await gitOut(
      checkout,
      ["commit", "--quiet", "--amend", "--no-edit"],
      signal,
    );
  } else if (written.exitCode !== 0) {
    throw new Error(
      `git diff --cached --quiet in ${checkout} failed (${written.ended}): ${written.stderr.trim()}`,
    );
  }
  const sha = await gitOut(checkout, ["rev-parse", "HEAD"], signal);

  // 4. Fast-forward the project's main — only from a clean checkout of it.
  const projectHead = await gitIn(
    projectPath,
    ["symbolic-ref", "--short", "HEAD"],
    signal,
  );
  if (projectHead.exitCode !== 0 || projectHead.stdout.trim() !== MAIN_BRANCH) {
    return refused(
      `The project's checkout ${projectPath} is not on ${MAIN_BRANCH} (${projectHead.exitCode === 0 ? `on ${projectHead.stdout.trim()}` : "detached HEAD"}), so its ${MAIN_BRANCH} cannot be fast-forwarded there. Ask the user to switch it back to ${MAIN_BRANCH}; nothing landed.`,
    );
  }
  const dirty = await gitOut(
    projectPath,
    ["status", "--porcelain", "--untracked-files=no"],
    signal,
  );
  if (dirty !== "") {
    return refused(
      `The project's checkout ${projectPath} has uncommitted changes, so its ${MAIN_BRANCH} is not fast-forwarded over them:\n${dirty}\nAsk the user to commit or discard them; nothing landed.`,
    );
  }
  const merge = await gitIn(
    projectPath,
    ["merge", "--ff-only", "--quiet", sha],
    signal,
  );
  if (merge.exitCode !== 0) {
    return refused(
      `Fast-forwarding ${MAIN_BRANCH} in ${projectPath} to ${sha} failed (${merge.ended}): ${tail(merge.stderr || merge.stdout)}\nNothing landed.`,
    );
  }
  const subject = req.message.split("\n", 1)[0] ?? "";
  return { kind: "landed", sha, subject };
}

function tail(text: string): string {
  const t = text.trim();
  return t.length > OUTPUT_TAIL_CHARS ? `…${t.slice(-OUTPUT_TAIL_CHARS)}` : t;
}
