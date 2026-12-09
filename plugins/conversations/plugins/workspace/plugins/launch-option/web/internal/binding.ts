import { useCallback } from "react";
import {
  combineResources,
  mapResource,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { useTaskAttempts } from "@plugins/tasks/plugins/tasks-core/web";
import type { LaunchBinding } from "@plugins/tasks/plugins/launch-options/web";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { resolvedTaskWorkspace } from "../../shared/schemas";
import { setTaskWorkspaceRemote } from "./api";

/**
 * Binds the control to an existing task's workspace. It shows the EFFECTIVE
 * one (`resolveTaskWorkspace`, live): the task's own, else the repository an
 * ancestor runs its tree in — marked inherited, with that ancestor — else the
 * worktree. A pick states the task's own row; the worktree picked under an
 * ancestor's repository is stated as a row too (clearing would inherit it).
 *
 * Disabled while the task has an attempt the user has not finished with: that
 * attempt's workspace is fixed, and its next conversations reuse it. A closed
 * attempt is a past run — the choice applies to the next one.
 */
export function useTaskWorkspaceBinding(
  taskId: string,
): LaunchBinding<WorkspaceSpec | null> {
  const resolved = useLive(resolvedTaskWorkspace, { taskId });
  const attempts = useTaskAttempts(taskId);
  const fetchEndpoint = useFetchEndpoint();
  const toast = useToast();

  const write = useCallback(
    (spec: WorkspaceSpec | null) => {
      setTaskWorkspaceRemote(fetchEndpoint, taskId, spec).catch(
        (err: unknown) => {
          toast({
            type: "task",
            category: "other",
            title: "Failed to set workspace",
            description: err instanceof Error ? err.message : String(err),
            variant: "error",
          });
        },
      );
    },
    [fetchEndpoint, taskId, toast],
  );

  return mapResource(
    combineResources({ resolved, attempts }),
    ({
      resolved: { spec, inheritedFrom, followedAncestor },
      attempts: list,
    }) => ({
      // The worktree is the option's `null`.
      value: spec.kind === "worktree" ? null : spec,
      // `null` (the worktree) is cleared, unless the tree above runs in a
      // repository the task would inherit again: then it is stated.
      onChange: (next: WorkspaceSpec | null) =>
        write(
          next === null && followedAncestor !== null
            ? { kind: "worktree" }
            : next,
        ),
      inheritedFrom: inheritedFrom ?? undefined,
      disabledReason: list.some((a) => a.retained)
        ? "This task already has an open attempt, which keeps its workspace. The choice applies once every attempt is closed."
        : undefined,
    }),
  );
}
