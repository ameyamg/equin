import { serveValue } from "@plugins/network/plugins/live/server";
import { _tasks } from "@plugins/tasks/plugins/tasks-core/server";
import { resolvedTaskWorkspace } from "../../shared/schemas";
import { tasksWorkspace } from "./tables";
import { resolveTaskWorkspaceSource } from "./mutations";

// A task's resolved workspace: recomputed on a write to any task (a move
// changes its chain) or any stated workspace — one small recursive read per
// task detail open.
export const resolvedTaskWorkspaceServed = serveValue(resolvedTaskWorkspace, {
  source: "db",
  reads: {
    tables: [_tasks, tasksWorkspace.table],
    reason:
      "the resolution walks the task's folder chain (tasks.folder_id) and reads the workspace each task up it states",
  },
  loader: ({ taskId }) => resolveTaskWorkspaceSource(taskId),
});
