import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { TasksSection } from "./components/tasks-section";

export default {
  description:
    "The Tasks card of a project's app: the open tasks (not done, not dropped) whose stated workspace is the project's repository — read live off the task tree through the exposed tasks_ext_workspace.project column, newest first, the most recent 100; a row opens the task.",
  contributions: [Projects.Section({ id: "tasks", component: TasksSection })],
} satisfies PluginDefinition;
