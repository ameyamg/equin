import { defineDataDir } from "@plugins/infra/plugins/paths/core";

/**
 * Repo workspaces: one git worktree per `repo` attempt (`<attemptId>/`), each
 * a checkout of a registered external repository (its admin entry lives in
 * that repository's own `.git/worktrees/`), on `claude-web/<attemptId>`
 * branched from its `main`. Reaped by `workspace.repo-reap` a week after the
 * attempt's task is done or dropped — never while it holds unlanded work.
 */
export const repoWorkspacesDir = defineDataDir({
  kind: "state",
  name: "repo-workspaces",
  owner: "conversations/workspace/repo",
  description:
    "Agent checkouts of registered external repositories, one git worktree per attempt: the agent's working copy until it lands its work on the repository's main",
  reclaim: {
    kind: "never",
    reason:
      "an agent's working copy, possibly holding work not landed yet; the workspace.repo-reap job removes one a week after its task is done or dropped, and only when nothing in it is unlanded",
  },
});

/**
 * One lock file per registered project (`<projectId>.lock`), held while a
 * `land` runs: main and worktree backends have separate databases, so only a
 * host-wide kernel lock serializes two lands onto one repository's `main`.
 */
export const repoLandLocksDir = defineDataDir({
  kind: "locks",
  name: "repo-land",
  owner: "conversations/workspace/repo",
  description:
    "Per-project land locks: held (flock) while an agent's land rebases onto, checks and fast-forwards a registered repository's main",
  reclaim: { kind: "restart" },
});

/**
 * One directory per land (`<landId>/`): `request.json` (what the agent asked to
 * land, written by the land tool before it enqueues the land's run) and
 * `outcome.json` (what the land did — landed or refused — written by the
 * run's child once it is over). The tool's call, or a later one resumed on
 * another backend, answers from the outcome.
 */
export const repoLandsDir = defineDataDir({
  kind: "state",
  name: "repo-lands",
  owner: "conversations/workspace/repo",
  description:
    "Agents' lands onto registered repositories: each land's request and its outcome (landed or refused), read back by the land tool",
  reclaim: { kind: "ttl", ttlDays: 30 },
});

export default [repoWorkspacesDir, repoLandLocksDir, repoLandsDir];
