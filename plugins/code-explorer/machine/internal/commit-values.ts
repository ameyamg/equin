import { serveValue } from "@plugins/network/plugins/live/machine";
import {
  commitFiles,
  commitInfo,
  type CommitDetail,
  type CommitFiles,
} from "@plugins/code-explorer/plugins/code-api/core";
import {
  LOG_FORMAT,
  parseGitLog,
  tryRunGit,
} from "@plugins/primitives/plugins/commit-list/server";
import {
  cappedRangeFiles,
  currentProjects,
  objectStoreRoot,
  SHA_RE,
} from "../../server/internal/commit-values";
import { resolveParentSha } from "../../server/internal/get-push-files";
import {
  workspaceAttemptIds,
  type WorkspaceAttempt,
} from "../../server/internal/resolve-worktree-path";
import { attemptWorkspacesServed } from "@plugins/tasks/plugins/tasks-core/server";
import type { Project } from "@plugins/conversations/plugins/workspace/core";
import { bodyWithoutTrailers } from "./commit-body";

// One commit's metadata and files, read with git from the repository's object
// store — desktop-only (`needsMachine` on both declarations).

/**
 * The shared row format, then the raw body (`%b`) as one more NUL-terminated
 * field: commit messages cannot hold a NUL, so the first one ends the row.
 */
const DETAIL_FORMAT = `${LOG_FORMAT}%b%x00`;

/**
 * A sha naming no commit is a determinate answer (`missing`), not a failure.
 * `tryRunGit` still throws `WorktreeGoneError` when the checkout itself has
 * vanished — a real fault, so it surfaces as one.
 */
export async function loadCommitInfo(
  worktree: string,
  attempts: readonly WorkspaceAttempt[],
  sha: string,
  projects: readonly Project[],
): Promise<CommitDetail> {
  const missing = () => commitInfo.refuse("missing", `no commit ${sha}`);
  if (!SHA_RE.test(sha)) throw missing();
  const root = await objectStoreRoot(
    worktree,
    attempts,
    projects,
    commitInfo.refuse,
  );
  const result = await tryRunGit(
    ["log", "-1", `--format=${DETAIL_FORMAT}`, `${sha}^{commit}`, "--"],
    root,
  );
  if (!result.ok) throw missing();
  const end = result.stdout.indexOf("\0");
  const row =
    end < 0 ? undefined : parseGitLog(result.stdout.slice(0, end + 1))[0];
  // `git log -1` either fails or emits exactly one record: an ok exit that
  // parses to nothing is a broken premise, not an answer to vouch for.
  if (!row) throw new Error(`git log -1 ${sha} produced no parseable commit`);
  const rawBody = result.stdout.slice(end + 1).replace(/\0\s*$/, "");
  return { ...row, body: bodyWithoutTrailers(rawBody, row.trailers.length) };
}

export async function loadCommitFiles(
  worktree: string,
  attempts: readonly WorkspaceAttempt[],
  sha: string,
  projects: readonly Project[],
): Promise<CommitFiles> {
  const missing = () => commitFiles.refuse("missing", `no commit ${sha}`);
  if (!SHA_RE.test(sha)) throw missing();
  const root = await objectStoreRoot(
    worktree,
    attempts,
    projects,
    commitFiles.refuse,
  );
  // Placed first, so an unknown sha is refused rather than read as a root
  // commit (`resolveParentSha` answers null for both).
  const exists = await tryRunGit(
    ["rev-parse", "--verify", "--quiet", `${sha}^{commit}`],
    root,
  );
  if (!exists.ok) throw missing();
  // The full sha the (possibly abbreviated) input resolved to: every git read
  // below and the answer name it, so nothing downstream re-resolves a prefix.
  const headSha = exists.stdout.trim();

  const baseSha = await resolveParentSha(root, headSha);
  if (!baseSha) {
    return { files: [], truncated: false, baseSha: headSha, headSha };
  }
  return {
    ...(await cappedRangeFiles(root, baseSha, headSha)),
    baseSha,
    headSha,
  };
}

// Notified by the attempt row alone, FOLLOWED (`attemptWorkspaces` by the
// id's attempt — none for a sentinel or a path): its workspace kind picks the
// repository whose object store answers (`objectStoreRoot`). Otherwise a
// commit's content is addressed by its sha and never moves; a refusal or an
// abbreviated sha's resolution re-asks on a remount, as before.
export const commitInfoServed = serveValue(commitInfo, {
  source: "external",
  changes: "notified",
  follows: (follow) => ({
    ws: follow(attemptWorkspacesServed, ({ worktree }) => ({
      ids: workspaceAttemptIds(worktree),
    })),
  }),
  loader: ({ worktree, sha }, { followed }) =>
    loadCommitInfo(worktree, followed.ws, sha, currentProjects()),
});

export const commitFilesServed = serveValue(commitFiles, {
  source: "external",
  changes: "notified",
  follows: (follow) => ({
    ws: follow(attemptWorkspacesServed, ({ worktree }) => ({
      ids: workspaceAttemptIds(worktree),
    })),
  }),
  loader: ({ worktree, sha }, { followed }) =>
    loadCommitFiles(worktree, followed.ws, sha, currentProjects()),
});
