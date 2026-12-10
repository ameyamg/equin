import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export default {
  description:
    "Projects — every registered external project (a repository equin hosts, Settings → Config → projects) is its own app: in the rail, Home, Isle and the launcher, one page: Play (its web export on the content host, cross-origin isolated) and Build, its repository (main's tip, its supervisor role), its runs, its open tasks and its declared commands, each with Run.",
  contributions: [],
} satisfies PluginDefinition;
