import {
  DEFAULT_WORKSPACE,
  WORKSPACE_KINDS,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";

/** One stated workspace up a task's folder chain: `depth` 0 is the task's own. */
export interface StatedWorkspace {
  depth: number;
  spec: WorkspaceSpec;
  /** The task stating it (absent where only the spec matters). */
  taskId?: string;
}

/**
 * {@link resolveStatedWorkspace}, with where the answer comes from: `own`, the
 * task's own entry (if any), and `followed`, the nearest ancestor entry it
 * inherits when it states none — known even when its own wins, so a surface
 * can tell that clearing the task's own would inherit it. Pure.
 */
export function resolveStatedWorkspaceSource(
  chain: readonly StatedWorkspace[],
): {
  spec: WorkspaceSpec;
  own: StatedWorkspace | null;
  followed: StatedWorkspace | null;
} {
  const own = chain.find((w) => w.depth === 0) ?? null;
  const followed =
    chain
      .filter(
        (w) => w.depth > 0 && WORKSPACE_KINDS[w.spec.kind].followsSubtasks,
      )
      .sort((a, b) => a.depth - b.depth)[0] ?? null;
  return {
    spec: own?.spec ?? followed?.spec ?? DEFAULT_WORKSPACE,
    own,
    followed,
  };
}

/**
 * The workspace a task's next attempt runs in, from the workspaces stated up
 * its chain (nearest first): its own, else the nearest ancestor's whose kind
 * `followsSubtasks` (a repo, or an explicit worktree — an opt-out stops the
 * walk; a scratch profile is one job's, so it is skipped), else the
 * worktree. Pure.
 */
export function resolveStatedWorkspace(
  chain: readonly StatedWorkspace[],
): WorkspaceSpec {
  return resolveStatedWorkspaceSource(chain).spec;
}
