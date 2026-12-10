import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Projects } from "@plugins/apps/plugins/projects/plugins/shell/web";
import { OverviewSection } from "./components/overview-section";

export default {
  description:
    "The Repository card of a project's app: the tip of its main (commit, subject, when), the supervisor role working in it — the topmost role whose own workspace is the repository, the one its failures on main are sent to — and what its .equin/project.json lacks (no manifest, one that does not parse, no app block, an icon that is not a Material Symbols name).",
  contributions: [
    Projects.Section({ id: "overview", component: OverviewSection }),
  ],
} satisfies PluginDefinition;
