import { _tasks } from "@plugins/tasks/plugins/tasks-core/server";
import { defineExtension } from "@plugins/infra/plugins/entity-extensions/server";
import { taskUserRequestShape } from "../../core";

export const tasksUserRequest = defineExtension(
  _tasks,
  "user_request",
  taskUserRequestShape,
);
// Re-exported so drizzle-kit discovers the underlying pgTable.
export const _tasksUserRequestExt = tasksUserRequest.table;
