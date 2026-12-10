import { z } from "zod";
import { liveValue } from "@plugins/network/plugins/live/core";
import { WorkspaceSpecSchema } from "@plugins/conversations/plugins/workspace/core";

/**
 * What a task's next attempt runs in (`resolveTaskWorkspace`): its own
 * workspace, else the nearest ancestor's whose kind follows subtasks (a
 * repository), else the worktree — with the ancestor it is inherited from
 * (`null` when the task states it, or it is the default). The task detail's
 * Workspace control shows it; a pick there still writes the task's own row.
 */
export const ResolvedTaskWorkspaceSchema = z.object({
  spec: WorkspaceSpecSchema,
  /** The ancestor task `spec` is inherited from; null when the task states it or it is the default. */
  inheritedFrom: z.string().nullable(),
  /**
   * The ancestor whose workspace the task inherits when it states none —
   * set even while its own wins. Picking the worktree under one is stated as
   * a row (clearing would inherit it again).
   */
  followedAncestor: z.string().nullable(),
});
export type ResolvedTaskWorkspace = z.infer<typeof ResolvedTaskWorkspaceSchema>;

export const resolvedTaskWorkspace = liveValue("task-workspaces.resolved", {
  schema: ResolvedTaskWorkspaceSchema,
  params: { taskId: z.string().min(1) },
});
