import { getConfig } from "@plugins/config_v2/server";
import { ensureMainWorktreeRoot } from "@plugins/infra/plugins/worktree/server";
import {
  findProject,
  projectsConfig,
  WORKSPACE_KINDS,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";

/**
 * The git repository an attempt's checkout belongs to — where its `main`, its
 * branch ref and its landed commits are read (`WORKSPACE_KINDS[kind].repository`):
 *
 * - `equin` — this repository (`ensureMainWorktreeRoot`). git-watcher follows
 *   its `main`, so a live read may use the watcher's copy of the tip.
 * - `project` — the registered project the spec names: its own `main`, read
 *   by `rev-parse` (nothing in this process follows it), its landed commits
 *   one per `land` (no push trailer).
 */
export interface AttemptRepository {
  readonly kind: "equin" | "project";
  /** A checkout of the repository: every ref read runs here. */
  readonly root: string;
}

/** Why an attempt's repository cannot be read, or the repository. */
export type RepositoryRead =
  | { kind: "ok"; repository: AttemptRepository }
  | { kind: "none"; reason: string };

/**
 * The repository of a workspace with the `git` capability. A repo
 * workspace's project no longer registered falls back to the attempt's own
 * checkout (a linked worktree reads the repository's refs as well); neither
 * left is an answer, not a throw: the standing is unmeasurable.
 *
 * `projects` is read at the call, not followed: a project re-pointed in
 * Settings reaches a subscribed attempt on its next recompute.
 */
export async function repositoryOf(
  spec: WorkspaceSpec,
  checkout: string | null,
): Promise<RepositoryRead> {
  switch (spec.kind) {
    case "worktree":
      return {
        kind: "ok",
        repository: { kind: "equin", root: await ensureMainWorktreeRoot() },
      };
    case "repo": {
      const project = findProject(
        getConfig(projectsConfig).projects,
        spec.project,
      );
      const root = project?.path ?? checkout;
      if (root === null || root === "") {
        return {
          kind: "none",
          reason: `repository "${spec.project}" is no longer registered and the checkout is gone`,
        };
      }
      return { kind: "ok", repository: { kind: "project", root } };
    }
    case "scratch":
      return {
        kind: "none",
        reason: `a ${WORKSPACE_KINDS.scratch.label.toLowerCase()} workspace is not a git checkout`,
      };
  }
}
