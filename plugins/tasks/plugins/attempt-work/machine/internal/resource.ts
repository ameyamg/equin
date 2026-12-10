import {
  attemptConversationIdsServed,
  attemptDeliveriesServed,
  attemptPushIdsServed,
  attemptWorkspacesServed,
} from "@plugins/tasks/plugins/tasks-core/server";
import { serveValue } from "@plugins/network/plugins/live/machine";
import { refHeadServed } from "@plugins/infra/plugins/git/plugins/git-watcher/server";
import { attemptWork } from "../../core/resources";
import {
  attemptFactsFrom,
  attemptWorkFrom,
  attemptWorkSignature,
  evictAttemptWork,
} from "../../server/internal/work";
import {
  followRepositoryRefs,
  projectCheckoutOf,
  repositoryRefsServed,
} from "./repository-refs";

// The facts of one load are the rows its follows just read — nothing else.
// In particular the load does NOT pull the push ledger current first. It used
// to (`PushLedger.ensureFresh()`), and that await could not change the value:
// `pushIds` was read before it ran, so a reconcile inserting this attempt's
// pushes only ever landed on the NEXT load, through the feed. All it did was
// hold the delivery — on a `main` advance the first tuple's load joined the
// ref reaction's reconcile (`git-coalesce:push-ledger`, 0.8–0.9 s under load on
// Dec 4), and since a flush drains this value's tuples one after another,
// every subscribed attempt waited behind it (report-1796066104-czqzoe). The
// ledger's freshness is not this value's to drive: the ref reaction re-derives
// it on every advance the watcher hears (the same "watched" tip a pull here
// read). What the pull also covered — a reaction that threw, or an
// attribution change (a conversation row) on an unmoved tip — now waits for
// the ledger's next pull (the next advance, a conversation's end, a decision
// read, a boot). Either way the ledger count is positive-only corroboration
// (I3): a row arriving late is one more recompute through the `pushIds`
// follow, never a wrong answer.

// A db-arm value whose DB reads are its FOLLOWS — the attempt's row, its
// conversation set, its pushes and its delivery, each one collection tuple —
// so a write reaches only the attempts whose facts it moves (a `viewed` write
// on a conversation, a write to another attempt: nothing). A git ref advance
// (local commit / rebase / sync-to-head, or main moving) changes the standing
// of every visible attempt — so `recomputeOn: [refHeadServed]` recomputes every
// subscribed attempt. git-watcher only tracks `main` + this worktree's own
// branch, so a notify already implies a relevant ref moved — no need to
// inspect the refName.
//
// The landed set is git-measured, so a ref advance is the COMPLETE refresh
// signal for it; the ledger only corroborates, and its own arrival moves the
// signature (see `attemptWorkEtag`) through the `pushIds` follow.
export const attemptWorkServed = serveValue(attemptWork, {
  source: "db",
  follows: (follow) => ({
    attempt: follow(attemptWorkspacesServed, ({ attemptId }) => ({
      ids: [attemptId],
    })),
    convIds: follow(attemptConversationIdsServed, ({ attemptId }) => ({
      where: { attemptId },
    })),
    pushIds: follow(attemptPushIdsServed, ({ attemptId }) => ({
      where: { attemptId },
    })),
    delivery: follow(attemptDeliveriesServed, ({ attemptId }) => ({
      ids: [attemptId],
    })),
  }),
  // A project's refs (a repo workspace's) are not git-watcher's: they are
  // heard through the checkout of each followed repo attempt
  // (`whileFollowing`, below) as `repositoryRefsServed`.
  recomputeOn: [refHeadServed, repositoryRefsServed],
  // A missing worktree is NOT automatically unresolved here, unlike
  // commits-graph's `onWorktree` collapse: `landed` is measurable from the main
  // repo even when the checkout is gone, and so is `pending` (the branch ref
  // survives `git worktree remove`). The only unresolved arm is a genuinely
  // unmeasurable standing — an attempt row that no longer exists. Every real git
  // failure THROWS rather than resolving to a confident-looking zero.
  loader: ({ attemptId }, { followed }) =>
    attemptWorkFrom(attemptId, attemptFactsFrom(followed)),
  // Cheap ETag: literally the memo's own signature over the same followed
  // facts — the very key the loader's read-through caches under, not a
  // separately-maintained twin of it. The two cannot drift, so a fresh ETag can
  // never certify a stale value (see
  // research/2026-07-09-global-etag-value-coproduction.md). Cost: 1–2 ungated
  // `rev-parse`, against the loader's `merge-base` + `rev-list --count` +
  // trailer-bearing `git log`.
  revalidate: ({ attemptId }, { followed }) =>
    attemptWorkSignature(attemptId, attemptFactsFrom(followed)),
  // Drop the attempt's memos once nobody watches it. Keyed by attemptId, so the
  // eviction needs no rows. Dropping a still-referenced entry is harmless —
  // it forces one cheap cold re-probe.
  whileSubscribed:
    ({ attemptId }) =>
    () =>
      evictAttemptWork(attemptId),
  // Hear a repo workspace's checkout's refs while its standing is watched —
  // re-pointed when its checkout moves, nothing for an equin or scratch one.
  whileFollowing: {
    over: (followed) => {
      const attempt = followed.attempt[0];
      return attempt ? projectCheckoutOf(attempt) : null;
    },
    start: (_params, { over: checkout }) =>
      checkout === null ? () => {} : followRepositoryRefs(checkout),
  },
});
