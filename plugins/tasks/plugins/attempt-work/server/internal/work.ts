/**
 * The attempt-work authority: one memoized answer to "where does this attempt
 * stand relative to `main`?", assembled from the git reads in `measure.ts` and the
 * DB facts that say WHICH git to read (the attempt's worktree, its conversation
 * set, its lifetime) — handed in as `AttemptFacts`, never read here by a memo.
 *
 * The pushes ledger appears here exactly once, as `ledgerPushes`, and only ever as
 * corroboration (invariant I3): a row proves a push happened, its absence proves
 * nothing. Nothing in this file concludes "nothing landed" from an empty table.
 */
import { withHeavyReadSlot } from "@plugins/infra/plugins/host/plugins/host-read-pool/server";
import { createSignedMemo } from "@plugins/infra/plugins/git/plugins/git-read-cache/server";
import { attemptBranchRef } from "@plugins/infra/plugins/worktree/core";
import { WorktreeGoneError } from "@plugins/primitives/plugins/commit-list/server";
import {
  resolved,
  unresolved,
  type Resolvable,
} from "@plugins/network/plugins/live/plugins/live-state/core";
import {
  getAttemptRow,
  hasAttemptDelivery,
  listConversationIdsForAttempt,
  listPushesForAttempt,
} from "@plugins/tasks/plugins/tasks-core/server";
import { isLandedDeliveryBasis } from "@plugins/tasks/plugins/tasks-core/core";
import {
  hasCapability,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";
import type { AttemptPending, AttemptWork } from "../../core/protocol";
import { standingOf, type Standing } from "../../core/standing";
import {
  readHeadSha,
  readLanded,
  readMainSha,
  readMainShaFromGit,
  readPendingFromBranchRef,
  readPendingInWorktree,
  readRefSha,
  readUncommitted,
} from "./measure";
import { attemptWorkEtag } from "./etag";
import { repositoryOf, type AttemptRepository } from "./repository";

// A commit cannot predate the attempt that authored it, so the trailer grep is
// bounded to the attempt's own lifetime. The one-hour pad absorbs clock
// adjustment (and a commit whose author/committer date was set by a rebase
// slightly before the attempt started).
const SINCE_PAD_MS = 60 * 60 * 1000;

/**
 * The DB facts an attempt's standing is measured from — every one of them, so
 * the measurement itself reads no database. Two producers, one shape:
 *
 * - the live value's followed rows (`../../machine/internal/resource.ts`,
 *   `attemptFactsFrom`) — read through collection tuples, so a write reaches
 *   only the attempts whose facts it moves;
 * - `readAttemptFacts`, the same facts by SQL, for the callers that are not a
 *   resource (the exit-drop guard).
 *
 * Every read is a TABLE's (`attempts`, `conversations`, `pushes`,
 * `attempt_deliveries`), never a view's: a view's read-set would make every
 * task or conversation write reach it (C36).
 */
export interface AttemptFacts {
  /** `null` once the attempt row is gone (its conversations went with it: FK cascade). */
  readonly attempt: {
    readonly workspace: WorkspaceSpec;
    /** `null` once worktree-cleanup has reaped the checkout — the branch ref remains. */
    readonly worktreePath: string | null;
    readonly createdAt: Date;
  } | null;
  /** The attempt's conversations, every kind, in no particular order. */
  readonly convIds: readonly string[];
  /** The push ledger's row count for the attempt — corroboration only (I3). */
  readonly ledgerPushes: number;
  /**
   * Whether the attempt recorded a landed non-push delivery: a scratch
   * workspace's whole standing, a repo workspace's `land` (corroboration
   * beside its git-measured landed commit).
   */
  readonly delivered: boolean;
}

/**
 * The followed rows of `attemptWorkServed`, as facts: the attempt's lookup
 * row (absent once it is gone), its conversation and push id sets, its
 * delivery row (present iff one was recorded).
 */
export function attemptFactsFrom(followed: {
  readonly attempt: readonly NonNullable<AttemptFacts["attempt"]>[];
  readonly convIds: readonly { readonly id: string }[];
  readonly pushIds: readonly unknown[];
  readonly delivery: readonly { readonly basis: string }[];
}): AttemptFacts {
  return {
    attempt: followed.attempt[0] ?? null,
    convIds: followed.convIds.map((c) => c.id),
    ledgerPushes: followed.pushIds.length,
    // Only a landed basis is landed work (a scratch hand-over, a repo
    // workspace's land); a finished run with nothing to land
    // (`nothing-to-land`) is not, so the standing stays `none`.
    delivered: followed.delivery.some((d) => isLandedDeliveryBasis(d.basis)),
  };
}

/**
 * The same facts by SQL — for a caller that is not a resource. Read whole,
 * so a scratch attempt pays a ledger pull it does not use (memoized: a
 * `main`-tip read when nothing moved); `listPushesForAttempt` pulls the
 * ledger current first, which a follower gets from the feed instead.
 */
export async function readAttemptFacts(
  attemptId: string,
): Promise<AttemptFacts> {
  const [attempt, convIds, pushes, delivered] = await Promise.all([
    getAttemptRow(attemptId),
    listConversationIdsForAttempt(attemptId),
    listPushesForAttempt(attemptId),
    hasAttemptDelivery(attemptId),
  ]);
  return {
    attempt,
    convIds,
    ledgerPushes: pushes.length,
    delivered,
  };
}

/** The measurement's inputs, all derived from the facts. */
interface WorkContext {
  /** The attempt's workspace: which repository it is a checkout of. */
  workspace: WorkspaceSpec;
  /** `null` once worktree-cleanup has reaped the checkout — the branch ref remains. */
  worktreePath: string | null;
  /** `refs/heads/claude-web/<attemptId>` — derived from the ONE definition. */
  branchRef: string;
  /** What the landed grep reads (see `LandedInput`). */
  landed: LandedInput;
  ledgerPushes: number;
  /** A recorded landed delivery (a repo workspace's `land`). */
  delivered: boolean;
}

// Unmeasurable when the attempt row is gone. Its conversations went with it (FK
// cascade), so the landed grep has nothing to filter on — the standing is
// genuinely unmeasurable rather than "nothing landed", and both the signature and
// the value say so.
//
// An attempt whose workspace has no git (a scratch dir) has no branch and no
// trailers to measure: its standing is its recorded delivery alone
// (`attempt_deliveries`), the fact a scratch agent writes instead of pushing.
// Without that answer a scratch task could never be dropped on close, and would
// stay `attempted` forever.
export type ContextRead =
  | { kind: "ok"; ctx: WorkContext }
  | { kind: "no-git"; delivered: boolean }
  | { kind: "unmeasurable"; reason: string };

/** The measurement's context, a pure function of the facts. */
export function contextFrom(
  attemptId: string,
  facts: AttemptFacts,
): ContextRead {
  const { attempt } = facts;
  if (!attempt) {
    return { kind: "unmeasurable", reason: "attempt no longer exists" };
  }
  if (!hasCapability(attempt.workspace.kind, "git")) {
    return { kind: "no-git", delivered: facts.delivered };
  }
  return {
    kind: "ok",
    ctx: {
      workspace: attempt.workspace,
      worktreePath: attempt.worktreePath,
      branchRef: attemptBranchRef(attemptId),
      landed: landedInputOf({
        createdAt: attempt.createdAt,
        convIds: facts.convIds,
      }),
      ledgerPushes: facts.ledgerPushes,
      delivered: facts.delivered,
    },
  };
}

// The worktree is the cheapest and most current place to read the attempt's
// tip, but an attempt outlives its checkout: `worktreePath` is a DB-held claim
// about a directory that may already be gone. That is a determinate state, not
// a failed read, so it falls through to the branch ref — which still holds the
// same commits. Detected by catching rather than by stat-then-run: a reap
// racing the probe would slip past any pre-check. Every other git failure
// propagates. `main`'s tip is not read here: it is the measurement's input
// (see "one snapshot" below).
async function probeHead(
  ctx: WorkContext,
  mainRepoRoot: string,
): Promise<string> {
  if (ctx.worktreePath) {
    try {
      return await readHeadSha(ctx.worktreePath);
    } catch (err) {
      if (!(err instanceof WorktreeGoneError)) throw err;
    }
  }
  // No ref ⇒ the literal "no-branch", the same determinate answer the measurement
  // reports, so the signature and the value it labels agree.
  return (await readRefSha(mainRepoRoot, ctx.branchRef)) ?? "no-branch";
}

// Same worktree-gone fall-through as `probeHead`, on the measuring path.
async function readPending(
  ctx: WorkContext,
  mainRepoRoot: string,
  mainSha: string,
): Promise<AttemptPending> {
  if (ctx.worktreePath) {
    try {
      return await readPendingInWorktree(ctx.worktreePath, mainSha);
    } catch (err) {
      if (!(err instanceof WorktreeGoneError)) throw err;
    }
  }
  return readPendingFromBranchRef(mainRepoRoot, ctx.branchRef, mainSha);
}

// ── the landed memo — one trailer grep, shared with commits-graph ───────────
// The landed set (the shas of `main`'s commits carrying the attempt's
// conversation trailers, and their distinct push ids) is a function of
// `main`'s history, the conversation set and the attempt's start — nothing
// else. Its own memo, so the chip's count (attempt-work) and the pane's rows
// (commits-graph's `landedShasFrom`) come from ONE grep however many of the
// two are subscribed, each handing the facts its own follows read.
//
// Keyed by `attemptId` (not by worktree): two attempts sharing a worktree
// have different conversation sets.

/** What the landed grep reads, as the caller holds it. */
interface LandedInput {
  /** Sorted, so it feeds the signature order-independently. */
  readonly convIds: readonly string[];
  readonly since: Date;
}

/** The landed memo's input: what it greps for, and the `main` tip it greps —
 * the snapshot the rest of the measurement reads too. */
interface LandedRead extends LandedInput {
  readonly mainSha: string;
  /** Where `main` and its commits are read, and what one landing is. */
  readonly repository: AttemptRepository;
}

/** The facts the landed set derives from, as a follower holds them. */
export interface LandedFacts {
  /** The attempt's start — the grep's floor. */
  readonly createdAt: Date;
  /** The attempt's conversations, in any order. */
  readonly convIds: readonly string[];
}

function landedInputOf(facts: LandedFacts): LandedInput {
  return {
    convIds: [...facts.convIds].sort(),
    since: new Date(facts.createdAt.getTime() - SINCE_PAD_MS),
  };
}

const landedMemo = createSignedMemo<
  { shas: string[]; pushIds: string[] },
  LandedRead
>({
  name: "attempt-landed",
  signature: async (_attemptId, input) =>
    `${input.mainSha}|${input.since.toISOString()}|${input.convIds.join(",")}`,
  // Reentrant inside attempt-work's own slot (one heavy slot for its whole
  // job); commits-graph's loader enters it here.
  compute: async (attemptId, input) =>
    withHeavyReadSlot(() =>
      readLanded(
        input.repository.root,
        { attemptId, convIds: new Set(input.convIds) },
        input.since,
        input.mainSha,
        input.repository.kind === "equin" ? "push" : "commit",
      ),
    ),
});

/**
 * The shas of this attempt's commits that `main` already contains,
 * newest-first — the landed set of the facts a follower holds (commits-graph:
 * its followed attempt row and conversation set). No "unmeasurable" arm: the
 * facts carry the attempt's start, so a caller holding them holds an attempt
 * that exists.
 */
export async function landedShasFrom(
  attemptId: string,
  facts: LandedFacts,
  repository: AttemptRepository,
): Promise<string[]> {
  const mainSha = await readMainSha(repository);
  const landed = await landedMemo.get(attemptId, {
    input: { ...landedInputOf(facts), mainSha, repository },
  });
  return landed.shas;
}

/** Drop an attempt's cached landed set (subscription-lifecycle cleanup). */
export function evictLandedShas(attemptId: string): void {
  landedMemo.evict(attemptId);
}

// ── the signed memo — one authority for `revalidate` and the loader ─────────
// `createSignedMemo` binds `signature` and `compute` at construction, so the
// resource's `revalidate` and its `loader` are provably the same authority over
// the same inputs. Before this pattern they were two independent call sites
// agreeing only by a comment — the drift that made `edited-files` certify a stale
// value with a fresh ETag, pinning the client on it forever via 304. See
// research/2026-07-09-global-etag-value-coproduction.md.
//
// Its input is the facts: the live value hands it the rows its follows just
// read, a direct caller the SQL read — the memo itself reads no database.
// The value it caches IS the wire payload, so a hit returns the very object
// the last load did, and the runtime's unchanged-value check (D8) sends
// nothing without a walk.
//
// Keyed by `attemptId` (not by worktree): the value is attempt-scoped — two
// attempts sharing a worktree have different conversation sets and different
// landed commits.
//
// ONE SNAPSHOT. `main`'s tip is the measurement's input, read once by the
// caller, and every read of `main` in it — the pending counts, the merge-base,
// the landed grep, the signature — reads that sha. They used to read `main`
// separately: the counts and the grep each as git held it, the signatures
// (this memo's and the landed memo's) as git-watcher's in-memory copy, which
// trails a ref advance by however late the file event arrives. Right after a
// push, the counts saw the new `main` (`ahead: 0`) while the landed memo
// answered from its entry signed on the old one (nothing landed) — together
// `"none"`, a state of no `main` at all — and exit_clean dropped a task whose
// commit had landed 21 s earlier (task-1794176984-s6phxk). Over one sha, a
// stale tip yields a stale but COHERENT answer: the attempt's commit is in
// HEAD and not in that `main`, so it reads `pending`, never `none`.
//
// `main` is the attempt's own repository's (`repositoryOf`): equin's for an
// equin worktree, the registered project's for a repo workspace.
type WorkRead =
  | Exclude<ContextRead, { kind: "ok" }>
  | {
      kind: "ok";
      ctx: WorkContext;
      repository: AttemptRepository;
      mainSha: string;
    };

/**
 * The context, its repository and that repository's `main` tip — `watched`
 * for a live value (the watcher's copy where there is one), `git` for a
 * decision (as git holds it now).
 */
async function workReadOf(
  attemptId: string,
  facts: AttemptFacts,
  main: "watched" | "git",
): Promise<WorkRead> {
  const read = contextFrom(attemptId, facts);
  if (read.kind !== "ok") return read;
  const repo = await repositoryOf(read.ctx.workspace, read.ctx.worktreePath);
  if (repo.kind === "none")
    return { kind: "unmeasurable", reason: repo.reason };
  const { repository } = repo;
  const mainSha =
    main === "watched"
      ? await readMainSha(repository)
      : await readMainShaFromGit(repository.root);
  return { kind: "ok", ctx: read.ctx, repository, mainSha };
}

const workMemo = createSignedMemo<Resolvable<AttemptWork>, WorkRead>({
  name: "attempt-work",
  signature: async (_attemptId, read) => {
    if (read.kind === "unmeasurable") return `unmeasurable:${read.reason}`;
    if (read.kind === "no-git") return `no-git:${read.delivered}`;
    const { ctx, repository, mainSha } = read;
    const headSha = await probeHead(ctx, repository.root);
    return attemptWorkEtag(
      headSha,
      mainSha,
      ctx.landed.convIds,
      ctx.ledgerPushes,
      ctx.worktreePath,
      ctx.delivered,
    );
  },
  compute: async (attemptId, read) => {
    if (read.kind === "unmeasurable") return unresolved(read.reason);
    if (read.kind === "no-git") {
      return resolved({
        pending: { kind: "no-branch" },
        landedCommits: 0,
        landedPushes: 0,
        ledgerPushes: 0,
        delivered: read.delivered,
      });
    }
    const { ctx, repository, mainSha } = read;
    // ONE heavy slot for the whole logical job: the pending counts and the landed
    // grep together (the landed memo's own slot is reentrant inside it). The
    // probe above was fully ungated.
    return withHeavyReadSlot(async () => {
      const [pending, landed] = await Promise.all([
        readPending(ctx, repository.root, mainSha),
        landedMemo.get(attemptId, {
          input: { ...ctx.landed, mainSha, repository },
        }),
      ]);
      return resolved({
        pending,
        landedCommits: landed.shas.length,
        landedPushes: landed.pushIds.length,
        ledgerPushes: ctx.ledgerPushes,
        delivered: ctx.delivered,
      });
    });
  },
});

// A live value reads equin's `main` from git-watcher's in-memory sha: it is
// recomputed on every advance the watcher hears (`recomputeOn: [refHeadServed]`;
// a project's refs through its checkout watch), so a late event costs latency,
// and — over one snapshot — never a wrong answer.
/** The resource's `revalidate`: the memo's own signature, not a twin of it. */
export async function attemptWorkSignature(
  attemptId: string,
  facts: AttemptFacts,
): Promise<string> {
  return workMemo.signature(attemptId, {
    input: await workReadOf(attemptId, facts, "watched"),
  });
}

/** The resource's `loader`: a read through the memo, over the followed facts. */
export async function attemptWorkFrom(
  attemptId: string,
  facts: AttemptFacts,
): Promise<Resolvable<AttemptWork>> {
  return workMemo.get(attemptId, {
    input: await workReadOf(attemptId, facts, "watched"),
  });
}

/** What `decideOnStanding` answers: the decision, and the `main` it read. */
export interface StandingDecision<D> {
  /** The caller's decision over the measured standing; unresolved when the standing could not be measured. */
  readonly decision: Resolvable<D>;
  /**
   * EQUIN's `main` tip as git held it when the standing was measured — the
   * one `rev-parse` of the decision, for the caller's next read of it (a close
   * pulling the push ledger current: tasks-core's `markConversationClosed`
   * `mainSha`), so one close reads `main` once. `undefined` when the attempt
   * was not measured against equin's `main` (a repo workspace's project, a
   * scratch dir): the ledger pull reads its own.
   */
  readonly equinMainSha: string | undefined;
}

/**
 * A DECISION over the attempt's standing — the exit-drop guard — not a
 * display: measured against its repository's `main` as git holds it now
 * (never the watcher's copy, which may not have heard a push that landed
 * seconds ago), through the same memo, so a caller pays nothing extra when a
 * subscriber already measured the same tips.
 *
 * And one fact the live value does not carry: a checkout holding uncommitted
 * work. Agents do not commit — `./equin push` does — so an agent that held
 * its push for review leaves ALL its work in the checkout and a branch
 * `ahead: 0`; read as `"none"`, its exit_clean dropped the task
 * (task-1794193514-ia99gm). It turns only `"none"` into `"pending"`: a landed
 * attempt is already safe from any drop, and a push requires a clean tree, so
 * what sits in a checkout after a landing is not the landing's to answer for.
 * Not on the live value because no signature of it sees an edit to the tree
 * (a chip would show the state as of the last ref move); a decision reads it
 * at the moment it decides.
 *
 * The caller hands its decision (`decide`, a pure function of the standing)
 * rather than reading the standing, so the tree is read only when it can move
 * the answer: a committed `"none"` whose decision differs from `"pending"`'s.
 * Drop & Close drops either way, so it pays no `git status`; `exit_clean`
 * delivers on `"none"` only, so it does (task-1795992025-ckdwkd).
 */
export async function decideOnStanding<D>(
  attemptId: string,
  decide: (standing: Standing) => D,
): Promise<StandingDecision<D>> {
  const facts = await readAttemptFacts(attemptId);
  const read = await workReadOf(attemptId, facts, "git");
  const equinMainSha =
    read.kind === "ok" && read.repository.kind === "equin"
      ? read.mainSha
      : undefined;
  const work = await workMemo.get(attemptId, { input: read });
  if (!work.resolved) return { decision: work, equinMainSha };
  // Only a git checkout has a tree to read (a scratch workspace's standing is
  // its delivery alone).
  const worktreePath = read.kind === "ok" ? read.ctx.worktreePath : null;
  const decision = await decideOverCommitted(
    standingOf(work.value),
    decide,
    async () => worktreePath !== null && (await hasUncommitted(worktreePath)),
  );
  return { decision: resolved(decision), equinMainSha };
}

/**
 * The decision over a committed standing, reading the tree (`uncommitted`)
 * only when it can move the answer: a committed `"none"` turns `"pending"`
 * when the checkout holds uncommitted work, so the tree is read only when the
 * decision on `"none"` differs from the one on `"pending"`.
 */
export async function decideOverCommitted<D>(
  committed: Standing,
  decide: (standing: Standing) => D,
  uncommitted: () => Promise<boolean>,
): Promise<D> {
  if (committed !== "none") return decide(committed);
  const ifNone = decide("none");
  const ifPending = decide("pending");
  if (ifNone === ifPending) return ifNone;
  return (await uncommitted()) ? ifPending : ifNone;
}

// A reaped checkout holds nothing uncommitted: its work, if any, is in the
// branch the pending counts already read.
async function hasUncommitted(worktreePath: string): Promise<boolean> {
  try {
    return await readUncommitted(worktreePath);
  } catch (err) {
    if (err instanceof WorktreeGoneError) return false;
    throw err;
  }
}

/** Drop an attempt's cached measurement (subscription-lifecycle cleanup). */
export function evictAttemptWork(attemptId: string): void {
  workMemo.evict(attemptId);
  landedMemo.evict(attemptId);
}
