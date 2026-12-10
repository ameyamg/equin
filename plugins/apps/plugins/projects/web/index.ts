import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export default {
  description:
    "Projects — a registered external project (a repository equin hosts, Settings → Config → projects) whose .equin/project.json declares an `app` block is its own app: in the rail, Home, Isle and the launcher, its tile opening the game itself (its web export on the content host, top-level in a new browser tab, cross-origin isolated) once built, else its own page (Play / Build, a link to Debug). Debug → Projects lists every registered repository, each with its page: its web export, its repository (main's tip, its supervisor role), its runs, its open tasks and its declared commands, each with Run.",
  contributions: [],
} satisfies PluginDefinition;
