import { GIT } from "@plugins/infra/plugins/paths/server";
import {
  spawnCaptured,
  type SpawnResult,
} from "@plugins/infra/plugins/spawn/core";

/**
 * A git command's ceiling: a wedge-breaker, far above what a small external
 * repository's metadata command takes (infra/worktree's calibration: git on
 * a loaded box suffers starvation, which no p99 bounds).
 */
const GIT_TIMEOUT_MS = 120_000;

/**
 * One git command in `cwd`, its exit code the caller's to branch on (a probe:
 * "is there a `main`?"). Bounded by {@link GIT_TIMEOUT_MS} and `signal`.
 */
export function gitIn(
  cwd: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<SpawnResult> {
  return spawnCaptured([GIT, "-C", cwd, ...args], {
    timeoutMs: GIT_TIMEOUT_MS,
    ...(signal ? { signal } : {}),
    wait: { layer: `git:${args[0] ?? ""}` },
  });
}

/** A git command that must succeed: its trimmed stdout, or a throw naming the command and git's own words. */
export async function gitOut(
  cwd: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<string> {
  const r = await gitIn(cwd, args, signal);
  if (r.timedOut || r.exitCode !== 0) {
    throw new Error(
      `git ${args.join(" ")} in ${cwd} failed (${r.ended}): ${r.stderr.trim() || r.stdout.trim() || "<no output>"}`,
    );
  }
  return r.stdout.trim();
}

/** The repository's local main branch — what a checkout branches from and lands on. */
export const MAIN_BRANCH = "main";
