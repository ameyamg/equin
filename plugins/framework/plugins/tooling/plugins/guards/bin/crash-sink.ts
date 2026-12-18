import {
  fileReportFromProcess,
  mergeBaseWithMain,
} from "@plugins/reports/plugins/outbox/plugins/file/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import type { CrashReportSink } from "../core/crash-report";

/**
 * The real sink: the report outbox, `git merge-base HEAD main`, and git in
 * `root` for whether the crashing files are this checkout's own (changed
 * since the merge-base, committed or not, or untracked). Nothing runs until a
 * guard crashes.
 */
export function outboxCrashSink(root: string): CrashReportSink {
  const git = async (args: string[]) => {
    const r = await spawnCaptured(["git", ...args], {
      cwd: root,
      timeoutMs: GIT_TIMEOUT_MS,
    });
    if (r.exitCode !== 0 && r.exitCode !== 1)
      throw new Error(
        `git ${args[0]} exited ${r.exitCode}: ${r.stderr.trim()}`,
      );
    return r;
  };
  return {
    file: (report) => fileReportFromProcess(report),
    mergeBase: () => mergeBaseWithMain(root),
    async changedSince(mergeBase, paths) {
      const diff = await git(["diff", "--quiet", mergeBase, "--", ...paths]);
      if (diff.exitCode === 1) return true;
      // `git diff` never sees a file git does not track: a new, unstaged one.
      const untracked = await git([
        "ls-files",
        "--others",
        "--exclude-standard",
        "--",
        ...paths,
      ]);
      return untracked.stdout.trim() !== "";
    },
  };
}

/** Per git read on the crash path; the hook's own timeout is far above. */
const GIT_TIMEOUT_MS = 30_000;
