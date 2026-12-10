import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { PlaySection } from "./components/play-section";

export default {
  description:
    "The Play card of a project's app page and of its page in Debug → Projects: opens the project's web export (its manifest's app.dir) top-level in a new browser tab on its own content origin (project-<id>.content.localhost), cross-origin isolated; disabled, saying so, while the export's index.html is not built. Its Build button runs the command the manifest's app.build names on the project's main, through the project runner (POST /api/projects/:project/commands/:command/run).",
  contributions: [
    Projects.Section({ id: "play", component: PlaySection }),
    Projects.AppSection({ id: "play", component: PlaySection }),
  ],
} satisfies PluginDefinition;
