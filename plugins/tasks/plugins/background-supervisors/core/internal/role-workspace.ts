import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import type { BackgroundSupervisor } from "./roles";

/**
 * A project's role: the role whose `workspace` is one `matches` accepts, the
 * smallest id when several do (so the answer never depends on the read's
 * order). `null` when no role sets one.
 */
export function roleWithWorkspace<
  R extends Pick<BackgroundSupervisor, "id" | "workspace">,
>(
  roles: readonly R[],
  matches: (workspace: WorkspaceSpec) => boolean,
): R | null {
  let best: R | null = null;
  for (const r of roles) {
    if (!r.workspace || !matches(r.workspace)) continue;
    if (best === null || r.id < best.id) best = r;
  }
  return best;
}

/**
 * The project a workspace works on: a `repo` workspace's registered project,
 * else `null` — equin itself (a worktree, or a scratch dir run by equin).
 */
function projectOfWorkspace(spec: WorkspaceSpec | null): string | null {
  return spec?.kind === "repo" ? spec.project : null;
}

/**
 * Whether `role` works on the same project as a conversation running in
 * `workspace`: its `workspace` names the same `repo` project, or neither is a
 * `repo` (both are equin's). An agent in another project's repository is
 * listed only that project's roles — equin's bug watchers and harness are not
 * its business.
 */
export function roleSharesProject(
  role: Pick<BackgroundSupervisor, "workspace">,
  workspace: WorkspaceSpec,
): boolean {
  return projectOfWorkspace(role.workspace) === projectOfWorkspace(workspace);
}
