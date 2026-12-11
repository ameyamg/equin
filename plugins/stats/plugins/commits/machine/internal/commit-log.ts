import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "@plugins/database/server";
import { ensureMainWorktreeRoot } from "@plugins/infra/plugins/worktree/server";
import { lastKnownMainSha } from "@plugins/infra/plugins/git/plugins/git-watcher/server";
import { GIT } from "@plugins/infra/plugins/paths/server";
import { createKeyedMutex } from "@plugins/packages/plugins/keyed-mutex/core";
import type { SpawnTier } from "@plugins/packages/plugins/spawn-priority/core";
import {
  spawnCaptured,
  spawnExpectOk,
} from "@plugins/infra/plugins/spawn/core";
import {
  LOG_FORMAT,
  parseHeaders,
  parseNumstatFiles,
  type CommitFiles,
  type CommitHeader,
  type CommitInfo,
} from "./parse-log";
import { readCommitLines, readCoveredTip, storeChunk } from "./line-store";

export type { CommitHeader, CommitInfo } from "./parse-log";

// Two reads of the main checkout's history, priced very differently:
//
// - The commit list (date, push and conversation trailers) is `git log`
//   without diffs: ~0.1 s for the whole history, memoized per tip.
// - Line stats need `git log --numstat`, a tree and blob diff per commit:
//   ~8 ms of git CPU per commit, 36 s for the whole history (8,283 commits,
//   main, Dec 11 — report-1797002569-ia6k5b). A commit's diff never changes,
//   so each commit is diffed ONCE into the database (`line-store.ts`): main's
//   boot warm-up brings it to the new tip (`ingest.ts`), and a read brings it
//   to the tip it reads at first (a no-op once the warm-up ran). A chart is
//   then the commit list plus one grouped DB read, whatever the excluded
//   paths. (Before, the diffs were stored in files named by a digest of the
//   parse code and by the excluded-paths filter, so an edit to the commit
//   trailers' code, or a new filter, re-diffed the whole history on the next
//   open: 36 s for a person waiting.)
//
// Two minutes is far above one chunk and exists only to stop a wedged child
// holding a stats read open forever.
const GIT_LOG_TIMEOUT_MS = 120_000;
const REV_PARSE_TIMEOUT_MS = 10_000;

/**
 * How many first-parent commits one `git log --numstat` call covers while a
 * history is walked: every call stays well inside GIT_LOG_TIMEOUT_MS on a
 * busy host (~2.5 s each on Dec 11), and a walk cut short (a timeout, a
 * restart) resumes from the last stored chunk instead of starting over.
 */
const CHUNK_COMMITS = 400;

async function git(
  root: string,
  args: string[],
  timeoutMs: number,
  tier?: SpawnTier,
) {
  return spawnExpectOk([GIT, "-C", root, ...args], { timeoutMs, tier });
}

/**
 * `main`'s tip — the history every series reads: as the ref watcher last
 * heard it (no spawn), else as git holds it now.
 */
export async function mainTip(root: string): Promise<string> {
  const known = lastKnownMainSha();
  if (known !== null) return known;
  const result = await git(
    root,
    ["rev-parse", "refs/heads/main"],
    REV_PARSE_TIMEOUT_MS,
  );
  return result.stdout.trim();
}

/** Whether `rev` names a commit this clone has (a stored tip from before a re-clone may not). */
async function hasCommit(root: string, rev: string): Promise<boolean> {
  const result = await spawnCaptured(
    [GIT, "-C", root, "cat-file", "-e", `${rev}^{commit}`],
    { timeoutMs: REV_PARSE_TIMEOUT_MS },
  );
  if (result.exitCode === 0) return true;
  // git's own answer for a name it cannot resolve; a kill, a timeout or any
  // other failure is no answer at all.
  if (
    result.exitCode === 128 &&
    !result.timedOut &&
    result.stderr.includes("Not a valid object name")
  )
    return false;
  throw new Error(
    `git cat-file -e ${rev} failed (${result.ended}): ${result.stderr.trim()}`,
  );
}

/** Whether `ancestor` is in `head`'s history (both known commits). */
async function isAncestor(
  root: string,
  ancestor: string,
  head: string,
): Promise<boolean> {
  const result = await spawnCaptured(
    [GIT, "-C", root, "merge-base", "--is-ancestor", ancestor, head],
    { timeoutMs: REV_PARSE_TIMEOUT_MS },
  );
  if (result.exitCode === 0) return true;
  if (result.exitCode === 1 && !result.timedOut) return false;
  throw new Error(
    `git merge-base --is-ancestor ${ancestor} ${head} failed (${result.ended}): ${result.stderr.trim()}`,
  );
}

/** The newest commit both histories hold, or null when they share none. */
async function mergeBase(
  root: string,
  a: string,
  b: string,
): Promise<string | null> {
  const result = await spawnCaptured([GIT, "-C", root, "merge-base", a, b], {
    timeoutMs: REV_PARSE_TIMEOUT_MS,
  });
  if (result.exitCode === 0) return result.stdout.trim();
  if (result.exitCode === 1 && !result.timedOut && result.stdout === "")
    return null;
  throw new Error(
    `git merge-base ${a} ${b} failed (${result.ended}): ${result.stderr.trim()}`,
  );
}

// --- The commit list (no diffs) -------------------------------------------

let headers: { head: string; commits: Promise<CommitHeader[]> } | null = null;

/** Every commit of `main`'s history, oldest first, without line stats. */
export async function getCommitHeaders(): Promise<CommitHeader[]> {
  const root = await ensureMainWorktreeRoot();
  return headersAt(root, await mainTip(root));
}

function headersAt(root: string, head: string): Promise<CommitHeader[]> {
  if (headers?.head === head) return headers.commits;
  const entry = {
    head,
    commits: git(
      root,
      ["log", LOG_FORMAT, "--reverse", head],
      GIT_LOG_TIMEOUT_MS,
    )
      .then((r) => parseHeaders(r.stdout))
      .catch((err: unknown) => {
        if (headers === entry) headers = null;
        throw err;
      }),
  };
  headers = entry;
  return entry.commits;
}

// --- Line stats (stored once per commit) ------------------------------------

/**
 * The first-parent commits after `since` (null = from the root) up to `head`,
 * every CHUNK_COMMITS-th one and `head` itself: the tips a walk stores. Each
 * is an ancestor of the next, so the ranges between them tile the history.
 */
async function chunkTips(
  root: string,
  head: string,
  since: string | null,
  chunkCommits: number,
): Promise<string[]> {
  const result = await git(
    root,
    [
      "rev-list",
      "--first-parent",
      "--reverse",
      head,
      ...(since === null ? [] : [`^${since}`]),
    ],
    REV_PARSE_TIMEOUT_MS,
  );
  const chain = result.stdout.split("\n").filter(Boolean);
  const tips = chain.filter(
    (_sha, i) => (i + 1) % chunkCommits === 0 || i === chain.length - 1,
  );
  if (tips.at(-1) !== head)
    throw new Error(
      `git rev-list --first-parent ${head} did not end at ${head} (${chain.length} commits)`,
    );
  return tips;
}

/** The files each commit `revs` names changed, oldest first. */
async function numstat(
  root: string,
  revs: string[],
  tier: SpawnTier,
): Promise<CommitFiles[]> {
  const result = await git(
    root,
    ["log", LOG_FORMAT, "--numstat", "--reverse", ...revs],
    GIT_LOG_TIMEOUT_MS,
    tier,
  );
  return parseNumstatFiles(result.stdout);
}

/**
 * Bring the stored line stats to cover `tip`: diff the commits since the
 * stored tip, a chunk at a time, each chunk stored with the tip it reaches. A
 * stored tip already past `tip` covers it. One that is not in `tip`'s history
 * (a rewritten history) is walked from where the two histories meet — every
 * commit before that is stored already; the rows of the abandoned commits
 * stay, unread (a read joins on `tip`'s commit list). None stored, or one this
 * clone does not have: from the root. Another process moving the stored tip
 * mid-walk (main's old and new slot across a switch) stops this walk at its
 * next chunk, and it starts over from where that one got.
 */
export async function walkLines(
  database: NodePgDatabase,
  root: string,
  tip: string,
  tier: SpawnTier,
  chunkCommits: number = CHUNK_COMMITS,
): Promise<void> {
  for (;;) {
    const covered = await readCoveredTip(database);
    if (covered === tip) return;
    let since: string | null = null;
    if (covered !== null && (await hasCommit(root, covered))) {
      if (await isAncestor(root, tip, covered)) return;
      since = (await isAncestor(root, covered, tip))
        ? covered
        : await mergeBase(root, covered, tip);
    }
    // The compare-and-set expects the stored tip as read, whatever the walk
    // starts from.
    let from = covered;
    let prev = since;
    let raced = false;
    for (const chunkTip of await chunkTips(root, tip, since, chunkCommits)) {
      // `^since` on every range: a tip's history may reach the stored
      // commits through a merge the first-parent chain never crossed.
      const excludes = [prev, since]
        .filter((s): s is string => s !== null)
        .map((s) => `^${s}`);
      const commits = await numstat(root, [chunkTip, ...excludes], tier);
      if (!(await storeChunk(database, { from, to: chunkTip, commits }))) {
        raced = true;
        break;
      }
      from = chunkTip;
      prev = chunkTip;
    }
    if (!raced) return;
  }
}

// One walk at a time in this process; the tip this process last saw covered
// skips the DB read on every later read at that tip.
const walks = createKeyedMutex("stats.commit-lines");
let coveredHere: string | null = null;

/**
 * The stored line stats cover `main`'s current tip once this resolves. Free
 * when this process already saw that tip covered; one DB read when another
 * process (main's boot warm-up) covered it; otherwise it diffs the commits
 * since — at `tier`: `background` for the warm-up, `inherit` for a read a
 * person waits on.
 */
export async function ensureCommitLinesFresh(tier: SpawnTier): Promise<string> {
  const root = await ensureMainWorktreeRoot();
  const tip = await mainTip(root);
  if (coveredHere === tip) return tip;
  await walks.run("main", async () => {
    if (coveredHere === tip) return;
    await walkLines(db, root, tip, tier);
    coveredHere = tip;
  });
  return tip;
}

/**
 * Every commit of `main`'s history with its line stats, oldest first.
 * `excludedPaths` leaves the files under those path prefixes out of each
 * commit's line stats; a commit with no file left (or none at all — a merge)
 * is left out.
 */
export async function getCommits(
  excludedPaths: readonly string[],
): Promise<CommitInfo[]> {
  const tip = await ensureCommitLinesFresh("inherit");
  const root = await ensureMainWorktreeRoot();
  const [commits, lines] = await Promise.all([
    headersAt(root, tip),
    readCommitLines(db, excludedPaths),
  ]);
  const result: CommitInfo[] = [];
  for (const c of commits) {
    const l = lines.get(c.sha);
    if (l !== undefined) result.push({ ...c, ...l });
  }
  return result;
}

// --- One commit per push ----------------------------------------------------

/**
 * Collapses commits sharing a push trailer into one per push: the last
 * commit's timestamp, the first conversation id found, and `absorb` folding
 * the rest into the first's copy. Commits without a push id are kept as-is.
 * Never mutates its input (the cached parse).
 */
function collapseByPush<C extends CommitHeader>(
  commits: readonly C[],
  copy: (c: C) => C,
  absorb: (into: C, c: C) => void,
): C[] {
  const result: C[] = [];
  const byPushId = new Map<string, C>();
  for (const commit of commits) {
    if (!commit.pushId) {
      result.push(commit);
      continue;
    }
    const existing = byPushId.get(commit.pushId);
    if (!existing) {
      const merged = copy(commit);
      byPushId.set(commit.pushId, merged);
      result.push(merged);
      continue;
    }
    existing.iso = commit.iso;
    if (!existing.conversationId && commit.conversationId) {
      existing.conversationId = commit.conversationId;
    }
    absorb(existing, commit);
  }
  return result;
}

/** One commit per push, without line stats. */
export function deduplicateHeadersByPushId(
  commits: readonly CommitHeader[],
): CommitHeader[] {
  return collapseByPush(
    commits,
    (c) => ({ ...c }),
    () => {},
  );
}

/** One commit per push, its line stats summed over the push's commits. */
export function deduplicateByPushId(commits: CommitInfo[]): CommitInfo[] {
  return collapseByPush(
    commits,
    // A deep copy: the sums below must never write into the cached parse.
    (c) => ({
      ...c,
      byExt: Object.fromEntries(
        Object.entries(c.byExt).map(([ext, s]) => [ext, { ...s }]),
      ),
    }),
    (existing, commit) => {
      existing.added += commit.added;
      existing.removed += commit.removed;
      for (const [ext, stats] of Object.entries(commit.byExt)) {
        const e = existing.byExt[ext] ?? { added: 0, removed: 0 };
        e.added += stats.added;
        e.removed += stats.removed;
        existing.byExt[ext] = e;
      }
    },
  );
}
