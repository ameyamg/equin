import { useLive } from "@plugins/network/plugins/live/web";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  choiceKeyOf,
  workspaceCatalog,
  type WorkspaceChoice,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";

/** Every workspace a task can name (preloaded, so ready at first paint). */
export function useWorkspaceCatalog(): ResourceResult<WorkspaceChoice[]> {
  return useLive(workspaceCatalog);
}

/**
 * The catalog choice a stored spec names: the worktree for `null` (the
 * option's default), else the one with the same key (`choiceKeyOf`).
 */
export function choiceFor(
  choices: readonly WorkspaceChoice[],
  spec: WorkspaceSpec | null,
): WorkspaceChoice | undefined {
  const key = choiceKeyOf(spec ?? { kind: "worktree" });
  return choices.find((c) => c.key === key);
}

/** What the option stores for a choice: the worktree is the default, stored as no value. */
export function specToStore(choice: WorkspaceChoice): WorkspaceSpec | null {
  return choice.spec.kind === "worktree" ? null : choice.spec;
}
