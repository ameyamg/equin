import { dirname } from "node:path";
import { readdir, stat } from "@plugins/packages/plugins/timed-fs/core";
import { z } from "zod";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { removeCheckout } from "@plugins/infra/plugins/worktree/server";
import { defineLogSink } from "@plugins/primitives/plugins/log-channels/server";
import { attemptEndings } from "@plugins/tasks/plugins/tasks-core/server";
import {
  attemptIdKind,
  type AttemptId,
} from "@plugins/tasks/plugins/task-ids/core";
import {
  announceWorkspacesReclaimed,
  WorkspaceReclaimed,
} from "@plugins/conversations/plugins/workspace/server";
import { repoWorkspacesDir } from "../../data-dirs";
import { gitIn } from "./git";
import { repoCheckoutExpired, type RepoDirFacts } from "./reap-policy";
import { describeUnlanded, readUnlanded } from "./unlanded";

const reapLog = defineLogSink({
  id: "workspace-repo-reap",
  description:
    "Repo workspace reaper: every project checkout removed, and every expired one KEPT because it holds work not landed (or is not a readable checkout) — the ones a person must look at.",
});

/**
 * Removes repo checkouts a week after their task is done or dropped
 * (`reap-policy.ts`) — never one holding unlanded work: an uncommitted or
 * untracked change, or a commit its project's `main` lacks. Such a checkout
 * is kept and logged on `workspace-repo-reap` as KEPT, every run, until
 * someone lands or discards it. Main only (the default for a schedule), like
 * the scratch reaper: main's database holds the attempts the app launched.
 */
export const repoReapJob = defineJob({
  name: "workspace.repo-reap",
  description:
    "Removes agent checkouts of registered repositories a week after their task is done or dropped, keeping (and logging) any that hold unlanded work.",
  hold: "minutes",
  inProcess:
    "Each checkout is decided and removed on its own; a run killed mid-way leaves the rest for the next one, and removing an already-removed checkout is a no-op.",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  schedule: { cron: "35 5 * * *" },
  async run({ ctx }) {
    const root = await repoWorkspacesDir.ensure();
    const entries = await readdir(root, { withFileTypes: true });
    const now = Date.now();
    const reclaimed: string[] = [];
    const failed: string[] = [];
    const dirs = entries.filter((e) => e.isDirectory()).map((e) => e.name);
    const endings = await attemptEndings(dirs);
    try {
      for (const name of dirs) {
        const dir = repoWorkspacesDir.file(name);
        if (!attemptIdKind.is(name)) {
          reapLog.publish(
            `KEPT ${dir}: not named for an attempt, so no repo workspace made it. Look at it and remove it by hand.`,
          );
          continue;
        }
        // Each checkout on its own: one that cannot be read or removed (a
        // git error, a failed prune) is KEPT and logged, and the rest are
        // still decided; the run then fails, naming every such checkout.
        try {
          const removed = await reapOne(name, dir, {
            root,
            now,
            ending: endings.get(name) ?? null,
            signal: ctx.signal,
          });
          if (removed) reclaimed.push(name);
        } catch (err) {
          if (ctx.signal.aborted) throw err;
          const why = err instanceof Error ? err.message : String(err);
          reapLog.publish(
            `KEPT ${dir}: deciding or removing it failed — ${why}`,
          );
          failed.push(`${dir}: ${why}`);
        }
      }
    } finally {
      // Every checkout removed so far, whatever stopped the loop (see the
      // scratch reaper): the directory name is the attempt id.
      await announceWorkspacesReclaimed(
        WorkspaceReclaimed.getContributions(),
        reclaimed,
      );
    }
    if (failed.length > 0)
      throw new Error(
        `${failed.length} repo checkout(s) could not be decided or removed (each kept and logged on workspace-repo-reap; every other checkout was decided):\n${failed.join("\n")}`,
      );
  },
});

/**
 * Decide one checkout and remove it when its time is up and nothing in it is
 * unlanded; `true` when removed. A checkout kept on purpose (not expired,
 * unreadable, unlanded work) answers `false`, logged when a person must look.
 */
async function reapOne(
  attemptId: AttemptId,
  dir: string,
  opts: {
    root: string;
    now: number;
    ending: RepoDirFacts["attempt"];
    signal: AbortSignal;
  },
): Promise<boolean> {
  const { mtimeMs } = await stat(dir);
  const expiry = repoCheckoutExpired(
    { mtimeMs, attempt: opts.ending },
    opts.now,
  );
  if (!expiry.expired) return false;
  const repoRoot = await repoRootOfCheckout(dir, opts.signal);
  if (repoRoot.kind === "unreadable") {
    reapLog.publish(
      `KEPT ${dir} (${expiry.reason}): not a readable git checkout — ${repoRoot.reason}. Look at it and remove it by hand.`,
    );
    return false;
  }
  const unlanded = await readUnlanded(dir, opts.signal);
  if (unlanded.kind === "unlanded") {
    reapLog.publish(
      `KEPT ${dir} (${expiry.reason}): it holds work not landed on ${repoRoot.path}'s main —\n${describeUnlanded(unlanded)}`,
    );
    return false;
  }
  reapLog.publish(`removing ${dir}: ${expiry.reason}`);
  await removeCheckout(
    repoRoot.path,
    { root: opts.root, attemptId },
    opts.signal,
  );
  return true;
}

/** The repository a checkout belongs to — read from the checkout itself, so a project removed from Settings is still found. */
async function repoRootOfCheckout(
  dir: string,
  signal: AbortSignal,
): Promise<
  { kind: "ok"; path: string } | { kind: "unreadable"; reason: string }
> {
  const r = await gitIn(
    dir,
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    signal,
  );
  if (r.exitCode !== 0) {
    return { kind: "unreadable", reason: r.stderr.trim() || r.ended };
  }
  return { kind: "ok", path: dirname(r.stdout.trim()) };
}
