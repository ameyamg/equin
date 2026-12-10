import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { PlaySection } from "./components/play-section";

export default {
  description:
    "The Play card of a project's app: opens the project's web export (its manifest's app.dir) top-level in a new browser tab on its own content origin (project-<id>.content.localhost), cross-origin isolated; disabled, saying so, while the export's index.html is not built.",
  contributions: [Projects.Section({ id: "play", component: PlaySection })],
} satisfies PluginDefinition;
