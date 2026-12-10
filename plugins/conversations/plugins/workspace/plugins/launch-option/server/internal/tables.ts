import { sql } from "drizzle-orm";
import { _tasks } from "@plugins/tasks/plugins/tasks-core/server";
import { defineExtension } from "@plugins/infra/plugins/entity-extensions/server";
import { taskWorkspaceShape } from "../../core";

// Per-task chosen workspace. Absent = the default worktree.
export const tasksWorkspace = defineExtension(
  _tasks,
  "workspace",
  taskWorkspaceShape,
  {
    columns: {
      // The registered project of a `repo` spec — derived, so it can never
      // disagree with the spec its writers set alone.
      project: {
        generated: () =>
          sql`CASE WHEN spec ->> 'kind' = 'repo' THEN spec ->> 'project' END`,
      },
    },
    // Derived from `spec`, which already moves `updatedAt`; a BEFORE trigger
    // sees a stored generated column's OLD value, so it must not read it.
    touchedBy: { project: false },
  },
);
export const _tasksWorkspaceExt = tasksWorkspace.table;
