import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { TaskLaunchServer } from "@plugins/tasks/plugins/launch-options/server";
import { LiveColumns } from "@plugins/network/plugins/live/server";
import { resolvedTaskWorkspaceServed } from "./internal/resource";
import {
  handlePutTaskWorkspace,
  handleDeleteTaskWorkspace,
} from "./internal/routes";
import {
  carryTaskWorkspace,
  inheritTaskWorkspace,
  parseTaskWorkspace,
  setTaskWorkspace,
} from "./internal/mutations";
import { putTaskWorkspace, deleteTaskWorkspace } from "../shared/endpoints";
import { workspaceLaunchOption } from "../core";
import { tasksWorkspace } from "./internal/tables";

export { tasksWorkspace };
export {
  getTaskWorkspace,
  resolveTaskWorkspace,
  setTaskWorkspace,
  stateTaskWorkspace,
} from "./internal/mutations";

export default {
  description:
    "Owns the tasks_ext_workspace side-table: the workspace (worktree, a scratch profile, or a registered repository) a task states; resolveTaskWorkspace — what a task's next attempt runs in: its own, else the nearest ancestor's whose kind follows subtasks (a repository) — read when the attempt is created. A filed subtask inherits a followed workspace explicitly. The stated repository's project (a generated column, derived from the spec) is exposed to every list whose rows reach a task (LiveColumns.Expose), so a project's app lists the tasks stating it.",
  contributions: [
    ...resolvedTaskWorkspaceServed.declare,
    // The stated project, folded into every list whose rows reach a task.
    LiveColumns.Expose(tasksWorkspace),
    TaskLaunchServer({
      def: workspaceLaunchOption,
      // An unknown profile, or one whose input has no defaults, is a 400
      // before the task is filed.
      validate: (spec) => {
        if (spec) parseTaskWorkspace(spec);
      },
      apply: ({ taskId }, spec) => setTaskWorkspace(taskId, spec),
      // Only a workspace the tree follows (a repo) is copied onto a filed
      // subtask; a task an agent files from a scratch task is not
      // implicitly scratch.
      inherit: inheritTaskWorkspace,
      // A hand-off's successor is the same run continued: it carries.
      carry: carryTaskWorkspace,
    }),
  ],
  httpRoutes: {
    [putTaskWorkspace.route]: handlePutTaskWorkspace,
    [deleteTaskWorkspace.route]: handleDeleteTaskWorkspace,
  },
} satisfies ServerPluginDefinition;
