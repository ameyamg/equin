import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { OverviewSection } from "./components/overview-section";

export default {
  description:
    "The Manifest card of a project's app: what the repository declares to equin in .equin/project.json — its web export folder and build command — or why it declares none (no manifest, no app block, a manifest that does not parse, an icon that is not a Material Symbols name).",
  contributions: [
    Projects.Section({ id: "overview", component: OverviewSection }),
  ],
} satisfies PluginDefinition;
