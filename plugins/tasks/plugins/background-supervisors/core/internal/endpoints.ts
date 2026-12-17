import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { SavedSymbolNameSchema } from "@plugins/ui/plugins/icons/plugins/saved-names/core";
import { conversationSectionIdKind } from "@plugins/conversations/plugins/conversations-view/plugins/queue/core";
import { WorkspaceSpecSchema } from "@plugins/conversations/plugins/workspace/core";

// The writes of the roles set. Rows reach clients only through the
// `background-supervisors.all` collection, which every write reaches through the
// change feed.

const RoleNameSchema = z.string().trim().min(1).max(80);

export const CreateBackgroundSupervisorBodySchema = z.object({
  name: RoleNameSchema,
  description: z.string().optional(),
  prompt: z.string().optional(),
  /** Absent: listed. */
  listed: z.boolean().optional(),
  /** A person's pick (never re-picked); absent: Haiku picks one. */
  icon: SavedSymbolNameSchema.optional(),
});
export type CreateBackgroundSupervisorBody = z.infer<
  typeof CreateBackgroundSupervisorBodySchema
>;

/**
 * Create a role. A name another role has (case-insensitive) is a 400, as is one past `BACKGROUND_SUPERVISORS_MAX`.
 */
export const createBackgroundSupervisor = defineEndpoint({
  route: "POST /api/background-supervisors",
  body: CreateBackgroundSupervisorBodySchema,
  response: z.object({ id: z.string() }),
});

export const UpdateBackgroundSupervisorBodySchema = z.object({
  name: RoleNameSchema.optional(),
  description: z.string().optional(),
  prompt: z.string().optional(),
  listed: z.boolean().optional(),
  /**
   * A person's pick, never re-picked; `null` hands the icon back to Haiku,
   * which picks one again.
   */
  icon: SavedSymbolNameSchema.nullable().optional(),
  /**
   * The queue section new sessions land in (a user section's id); `null`:
   * the Queue. An unknown section is a 400.
   */
  section: conversationSectionIdKind.schema.nullable().optional(),
  /**
   * Where the role's work runs (its project); `null`: the worktree. One a task could not launch in (an
   * unknown project or scratch profile) is a 400.
   */
  workspace: WorkspaceSpecSchema.nullable().optional(),
});
export type UpdateBackgroundSupervisorBody = z.infer<
  typeof UpdateBackgroundSupervisorBodySchema
>;

/** Edit a role in place; a name or description change re-picks an auto icon. */
export const updateBackgroundSupervisor = defineEndpoint({
  route: "PATCH /api/background-supervisors/:id",
  body: UpdateBackgroundSupervisorBodySchema,
});

/**
 * The edit of a role's name or description is done (the field was left):
 * running agents are sent the Background supervisors section again. Name and
 * description writes autosave while typed and announce nothing themselves —
 * only a committed edit reaches the agents, never a draft.
 */
export const publishBackgroundSupervisorListing = defineEndpoint({
  route: "POST /api/background-supervisors/:id/publish-listing",
});

/**
 * Delete a role. Refused (409) while it has a live session (end it first) or
 * a backlog (route it to another role first). Otherwise what it owned is
 * released, never deleted: its ended sessions' roots state the interactive
 * mandate instead, and the tasks lose their owner.
 */
export const deleteBackgroundSupervisor = defineEndpoint({
  route: "DELETE /api/background-supervisors/:id",
});

export const SetTaskSupervisorBodySchema = z.object({
  /** The role that owns the task from now on; `null`: no role. */
  supervisor: z.string().min(1).nullable(),
});
export type SetTaskSupervisorBody = z.infer<typeof SetTaskSupervisorBodySchema>;

/**
 * Route a task to a role (the task header's Supervisor select): a backlog
 * task moves to that role's backlog; `null` takes it out of every backlog.
 * An unknown role is a 400.
 */
export const setTaskSupervisor = defineEndpoint({
  route: "PUT /api/tasks/:taskId/supervisor",
  body: SetTaskSupervisorBodySchema,
});
