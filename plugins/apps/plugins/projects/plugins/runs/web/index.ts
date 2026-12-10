import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { RunsSection } from "./components/runs-section";

export default {
  description:
    "The Builds card of a project's page: its app's builds on main (a person's Build, main's auto-build — the runs surface lists only those; a land's or an agent's check shows in its conversation's op status), newest first, live — the shared runs surface (RunsDataView) pinned to a view locked to the project, so a row opens its log and carries Run on main like everywhere else.",
  contributions: [Projects.Section({ id: "runs", component: RunsSection })],
} satisfies PluginDefinition;
