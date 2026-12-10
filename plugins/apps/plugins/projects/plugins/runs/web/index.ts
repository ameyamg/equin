import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { RunsSection } from "./components/runs-section";

export default {
  description:
    "The Runs card of a project's app: every run of the project's declared commands (a land's check, an agent's run_project_command, a person's Run or Build), newest first, live — the shared runs surface (RunsDataView) pinned to a view locked to the project, so a row opens its log and carries Run on main like everywhere else.",
  contributions: [Projects.Section({ id: "runs", component: RunsSection })],
} satisfies PluginDefinition;
