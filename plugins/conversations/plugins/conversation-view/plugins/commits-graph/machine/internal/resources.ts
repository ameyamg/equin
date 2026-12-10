import { serveValue } from "@plugins/network/plugins/live/machine";
import { WorktreeGoneError } from "@plugins/primitives/plugins/commit-list/server";
import {
  resolved,
  unresolved,
} from "@plugins/network/plugins/live/plugins/live-state/core";
import { refHeadServed } from "@plugins/infra/plugins/git/plugins/git-watcher/server";
import {
  attemptConversationIdsServed,
  attemptWorkspacesServed,
} from "@plugins/tasks/plugins/tasks-core/server";
import { attemptCheckoutOf } from "@plugins/tasks/plugins/tasks-core/core";
import {
  missingCapability,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";
import {
  evictLandedShas,
  landedShasFrom,
  probeHeadMain,
  repositoryOf,
  type AttemptRepository,
} from "@plugins/tasks/plugins/attempt-work/server";
import {
  followRepositoryRefs,
  projectCheckoutOf,
  repositoryRefsServed,
} from "@plugins/tasks/plugins/attempt-work/machine";
import { commitsGraph } from "../../shared/resources";
import { computeGraph, evictWorktree } from "./compute-graph";
import { graphEtag } from "./etag";

/** The graph's followed rows: the attempt's row and its conversation set. */
interface GraphFollowed {
  readonly attempt: readonly GraphAttempt[];
  readonly convIds: readonly { readonly id: string }[];
}
interface GraphAttempt {
  readonly workspace: WorkspaceSpec;
  readonly worktreePath: string;
  readonly filesPending: boolean;
  readonly createdAt: Date;
}

// An attempt outlives its worktree: the row (and the chip subscribed to it) stay
// after worktree-cleanup reaps the directory, so `worktreePath` is a DB-held
// claim about a dir that may be gone. That is the SAME determinate state as "no
// worktree at all" (or no attempt row) — not a failed read — so all collapse
// onto the caller's `gone` value. Checked by catching, not by stat-then-run: a
// reap racing the compute would slip past any pre-check. Every other git
// failure propagates. An attempt whose workspace has no git (a scratch dir)
// has no graph to draw — the chip is gated on the git capability, but the
// pane is reachable by URL — so it answers that reason, its own determinate
// state, never a thrown 500. A git checkout is drawn against its own
// repository's `main` (equin's, or a registered project's).
async function onWorktree<T>(
  followed: GraphFollowed,
  gone: (reason: string) => T,
  compute: (
    worktreePath: string,
    attempt: GraphAttempt,
    repository: AttemptRepository,
  ) => Promise<T>,
): Promise<T> {
  const attempt = followed.attempt[0];
  if (!attempt) return gone("worktree unavailable");
  const noGit = missingCapability(attempt.workspace.kind, "git");
  if (noGit !== null) return gone(`the commits graph is ${noGit}`);
  // No checkout before the spawn wrote its files (`attemptCheckoutOf`): the
  // followed row's flip re-runs this then, so it is "not yet", not "gone".
  const wt = attemptCheckoutOf(attempt);
  if (wt === null) return gone("worktree unavailable");
  const repo = await repositoryOf(attempt.workspace, wt);
  if (repo.kind === "none") return gone(repo.reason);
  try {
    return await compute(wt, attempt, repo.repository);
  } catch (err) {
    if (!(err instanceof WorktreeGoneError)) throw err;
    evictWorktree(wt);
    return gone("worktree unavailable");
  }
}

// A db-arm value whose DB reads are its FOLLOWS — the attempt's row (its
// checkout and start) and its conversation set (the landed grep's trailer
// filter), each one collection tuple — so a write reaches only the attempts
// whose rows it moves. It follows those two, not attempt-work's value: the
// wire payload drops the landed shas, and the two share them through
// attempt-work's landed memo (`landedShasFrom`) — one trailer grep.
export const commitsGraphServed = serveValue(commitsGraph, {
  source: "db",
  follows: (follow) => ({
    attempt: follow(attemptWorkspacesServed, ({ attemptId }) => ({
      ids: [attemptId],
    })),
    convIds: follow(attemptConversationIdsServed, ({ attemptId }) => ({
      where: { attemptId },
    })),
  }),
  // A `main` or branch advance recomputes every subscribed attempt — exactly
  // the panes on screen. The landed set is derived from `main`'s own history
  // (attempt-work greps the conversation trailers), so a commit can only join
  // it by landing on `main` — which git-watcher reports — or by a
  // conversation joining the attempt, which the `convIds` follow reports.
  // There is deliberately no pushes dependency: the graph does not read the
  // ledger at all. git-watcher only tracks `main` + this worktree's own
  // branch, so a notify already implies a relevant ref moved — no need to
  // inspect the refName.
  //
  // A repo workspace's refs (its branch, its project's `main`) are not
  // git-watcher's: they are heard through its checkout while followed
  // (`whileFollowing`, below) as `repositoryRefsServed`.
  recomputeOn: [refHeadServed, repositoryRefsServed],
  loader: ({ attemptId }, { followed }) =>
    onWorktree(followed, unresolved, async (wt, attempt, repository) =>
      resolved(
        await computeGraph(
          wt,
          repository,
          await landedShasFrom(
            attemptId,
            {
              createdAt: attempt.createdAt,
              convIds: followed.convIds.map((c) => c.id),
            },
            repository,
          ),
        ),
      ),
    ),
  // Cheap ETag over the same followed rows: the graph value derives from
  // (headSha, mainSha, mergeBase, landedShas) of one checkout. mergeBase is a
  // pure function of the two tips (immutable history); the landed set of
  // `main`'s history and the conversation set — so the tips, the conversation
  // ids and the checkout cover every input, with no DB read of its own (an
  // adopted conversation moves the landed set with no ref moving: without its
  // ids here, a stale 304). No worktree ⇒ `unresolved(...)`, so a stable
  // "no-worktree" sentinel keeps that determinate non-value up-to-date — ETag
  // and value are one consistent pair from the SAME `onWorktree` branch,
  // honest ("unknown") rather than an empty graph stand-in. Cost: 1–2 ungated
  // `rev-parse`, vs. the loader's additional `merge-base` and
  // up-to-250-commit `git log`s.
  revalidate: (_params, { followed }) =>
    onWorktree(
      followed,
      (reason) => `no-worktree:${reason}`,
      async (wt, _attempt, repository) => {
        const { headSha, mainSha } = await probeHeadMain(wt, repository);
        return graphEtag(
          headSha,
          mainSha,
          followed.convIds.map((c) => c.id),
          wt,
        );
      },
    ),
  // Drop the attempt's landed set once nobody watches the attempt — keyed by
  // attemptId, so it needs no rows and a moved row never restarts it.
  // Dropping a still-referenced entry is harmless — it forces a cheap cold
  // re-probe.
  whileSubscribed:
    ({ attemptId }) =>
    () =>
      evictLandedShas(attemptId),
  // Drop the worktree's git memo once nobody watches it — the checkout this
  // start was handed (`over`, the attempt's path alone): a re-point (the
  // attempt's `worktree_path` moved) drops the old one, and a conversation
  // joining or leaving the attempt restarts nothing.
  //
  // A repo workspace's checkout is also where its refs are heard
  // (`followRepositoryRefs`), for as long as the graph follows it.
  whileFollowing: {
    over: (followed) => {
      const attempt = followed.attempt[0];
      if (!attempt) return null;
      const wt = attemptCheckoutOf(attempt);
      return wt === null
        ? null
        : { wt, project: projectCheckoutOf(attempt) !== null };
    },
    start: async (_params, { over }) => {
      const stopRefs =
        over?.project === true ? await followRepositoryRefs(over.wt) : null;
      return () => {
        stopRefs?.();
        if (over) evictWorktree(over.wt);
      };
    },
  },
});
