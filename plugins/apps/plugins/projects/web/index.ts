import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export default {
  description:
    "Projects — every registered external project (a repository equin hosts, Settings → Config → projects) is its own app: in the rail, Home, Isle and the launcher, with an overview and a Play button that opens its web export on the content host, cross-origin isolated.",
  contributions: [],
} satisfies PluginDefinition;
