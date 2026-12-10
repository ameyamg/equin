import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { defineExtensionShape } from "@plugins/infra/plugins/entity-extensions/core";
import { exposedColumns } from "@plugins/network/plugins/live/core";
import { tasksEntityRef } from "@plugins/tasks/plugins/tasks-core/core";
import {
  DEFAULT_WORKSPACE,
  WorkspaceSpecSchema,
  type WorkspaceSpec,
} from "@plugins/conversations/plugins/workspace/core";

/**
 * One task's chosen workspace, stored in the `tasks_ext_workspace`
 * entity-extension table (1:1 per task). No row = the default worktree.
 *
 * `project` is derived by the database from `spec` (a STORED generated
 * column: the registered project of a `repo` spec, else null), so it can
 * never disagree with it. It is exposed on every list whose rows reach a task
 * (`tasks_ext_workspace.project`): a project's app lists the tasks stating
 * it. Only a STATED workspace counts: a task that inherits its tree's
 * repository with no row of its own (an adopted task) reads null here.
 */
export const taskWorkspaceShape = defineExtensionShape({
  key: "taskId",
  fields: {
    spec: jsonField<WorkspaceSpec>({
      schema: WorkspaceSpecSchema,
      default: DEFAULT_WORKSPACE,
    }),
    project: nullable(textField({ label: "Project" })),
  },
  exposes: {
    parent: tasksEntityRef,
    name: "workspace",
    fields: { project: {} },
  },
  wireTimestamps: ["updatedAt"],
});
export const TaskWorkspaceSchema = taskWorkspaceShape.schema;
export type TaskWorkspace = z.infer<typeof TaskWorkspaceSchema>;

/** The exposed `project` column of every task list (`tasks_ext_workspace.project`). */
export const taskWorkspaceColumns = exposedColumns(taskWorkspaceShape.exposure);
