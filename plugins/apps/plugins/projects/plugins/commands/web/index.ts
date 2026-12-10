import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import {
  CommandActions,
  commandActions,
  CommandsSection,
} from "./components/commands-section";

export default {
  description:
    "The Commands card of a project's app: the commands its .equin/project.json declares (name, command line, CPU units and timeout), each with Run — the command on the project's main through the project runner, as a person's Run (POST /api/projects/:project/commands/:command/run); the run shows under Runs.",
  slots: { "command-actions": CommandActions },
  contributions: [
    Projects.Section({ id: "commands", component: CommandsSection }),
    ...commandActions,
  ],
} satisfies PluginDefinition;
