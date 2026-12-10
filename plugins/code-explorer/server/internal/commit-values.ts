import { isAbsolute } from "node:path";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  COMMIT_FILES_MAX,
  commitInfo,
  pushFiles,
  type CommitFiles,
} from "@plugins/code-explorer/plugins/code-api/core";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { getConfig } from "@plugins/config_v2/server";
import {
  findProject,
  projectsConfig,
  type Project,
} from "@plugins/conversations/plugins/workspace/core";
import { attemptCheckoutOf } from "@plugins/tasks/plugins/tasks-core/core";
import { attemptWorkspacesServed } from "@plugins/tasks/plugins/tasks-core/server";
import { resolveCheckoutRoot } from "./checkout-root";
import {
  workspaceAttemptIds,
  type WorkspaceAttempt,
} from "./resolve-worktree-path";
import { getRangeFiles } from "./get-push-files";
import { pushRangeReads, resolvePushRange } from "./push-range";

/**
 * A sha and only a sha: named refs (`HEAD`, `main`) move, so they are not
 * immutable. Abbreviations (7+) stay accepted — the commit-link chip resolves
 * the short sha an author typed — so `commitFiles` answers with the FULL sha it
 * resolved, never the abbreviation echoed back.
 */
export const SHA_RE = /^[0-9a-f]{7,40}$/;

/** Both values declare the same refusals, so either's `refuse` builds them. */
export type Refuse = typeof commitInfo.refuse;

/**
 * The checkout whose object store answers for `worktree`, given the attempt
 * row it names (`workspaceAttemptIds` — none for a sentinel or a path) — the
 * one place a commit read learns WHICH repository a workspace is a checkout
 * of, by the spec's kind (as `WORKSPACE_KINDS[kind].repository` declares it;
 * the switch narrows the spec, so a repo's `project` is read where it exists):
 *
 * - `main`, `self`, an equin worktree's attempt id, or an id with no row here
 *   (an attempt of another database): this repository. Every linked worktree
 *   shares its one object database, and an attempt's `worktreePath` goes stale
 *   the moment `worktree-cleanup` reaps it while the store keeps the commit.
 * - A repo workspace's attempt id: its registered project's checkout, whose
 *   store every worktree of that repository shares (the attempt's own checkout
 *   when the project is no longer registered and the checkout still exists).
 * - A scratch workspace's: refused `no-checkout` — it is not a git checkout.
 * - An absolute path: the checkout at that toplevel, refused `no-checkout`
 *   when it names none.
 *
 * `projects` is the registered list ({@link currentProjects} in a loader) —
 * read at load, not followed: a project re-pointed in Settings reaches a
 * subscribed commit on its next mount.
 */
export async function objectStoreRoot(
  worktree: string,
  attempts: readonly WorkspaceAttempt[],
  projects: readonly Project[],
  refuse: Refuse,
): Promise<string> {
  if (isAbsolute(worktree)) {
    const root = await resolveCheckoutRoot(worktree);
    if (root === null)
      throw refuse("no-checkout", `no checkout at ${worktree}`);
    return root;
  }
  if (attempts.length > 1) {
    throw new Error(
      `workspace ${worktree}: ${attempts.length} attempt rows for one id`,
    );
  }
  const attempt = attempts[0];
  if (attempt === undefined) return REPO_ROOT;
  const spec = attempt.workspace;
  switch (spec.kind) {
    case "worktree":
      return REPO_ROOT;
    case "scratch":
      throw refuse(
        "no-checkout",
        `workspace ${worktree} is a scratch directory, not a git checkout`,
      );
    case "repo": {
      const project = findProject(projects, spec.project);
      const path = project?.path ?? attemptCheckoutOf(attempt);
      const root = path === null ? null : await resolveCheckoutRoot(path);
      if (root === null) {
        throw refuse(
          "no-checkout",
          `workspace ${worktree} runs in repository "${spec.project}", which is no longer registered and whose checkout is gone`,
        );
      }
      return root;
    }
  }
}

/** The registered projects now — what a loader hands {@link objectStoreRoot}. */
export function currentProjects(): readonly Project[] {
  return getConfig(projectsConfig).projects;
}

/**
 * The files of the push `pushId`: its range (`resolvePushRange` — the push's
 * rows ordered by ancestry) diffed as `baseSha..headSha`.
 */
export async function loadPushFiles(
  worktree: string,
  attempts: readonly WorkspaceAttempt[],
  pushId: string,
): Promise<CommitFiles> {
  const root = await objectStoreRoot(
    worktree,
    attempts,
    currentProjects(),
    pushFiles.refuse,
  );
  const range = await resolvePushRange(root, pushId);
  switch (range.kind) {
    case "no-push":
      throw pushFiles.refuse("missing", `no push ${pushId}`);
    case "missing":
      throw pushFiles.refuse(
        "missing",
        `a commit of push ${pushId} is not in the repository`,
      );
    case "no-base":
      throw pushFiles.refuse(
        "no-base",
        `${range.first} is a root commit: push ${pushId} has no base to diff from`,
      );
    case "ok":
      break;
  }
  const { baseSha, headSha } = range;
  return {
    ...(await cappedRangeFiles(root, baseSha, headSha)),
    baseSha,
    headSha,
  };
}

/** A range's files, the first {@link COMMIT_FILES_MAX} by path, and whether more were dropped. */
export async function cappedRangeFiles(
  root: string,
  baseSha: string,
  headSha: string,
): Promise<Pick<CommitFiles, "files" | "truncated">> {
  const files = await getRangeFiles(root, baseSha, headSha);
  if (!files) throw new Error(`git diff ${baseSha} ${headSha} failed`);
  return {
    files: files.slice(0, COMMIT_FILES_MAX),
    truncated: files.length > COMMIT_FILES_MAX,
  };
}

// External: the truth is a diff of two commits in git, which never moves once
// the range is known — the range itself is the push's ledger rows, declared as
// the value's reads, so a row of the push landing recomputes it. The worktree's
// attempt row is followed: its workspace kind picks the object store.
export const pushFilesServed = serveValue(pushFiles, {
  source: "external",
  changes: "notified",
  reads: pushRangeReads,
  follows: (follow) => ({
    ws: follow(attemptWorkspacesServed, ({ worktree }) => ({
      ids: workspaceAttemptIds(worktree),
    })),
  }),
  loader: ({ worktree, pushId }, { followed }) =>
    loadPushFiles(worktree, followed.ws, pushId),
});
