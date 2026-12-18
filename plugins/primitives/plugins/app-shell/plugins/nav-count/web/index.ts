import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { NavCount, LiveNavCount } from "./components/nav-count";
export { SourceNavCount } from "./components/source-nav-count";
export type { CountSource } from "./components/source-nav-count";

export default {
  description:
    "The one count a row draws at its end (\"Inbox 12\"), from data: NavCount draws Counts (a number, a Count — n, tone plain | attention | live, label — or a list), LiveNavCount a read of them (nothing while loading, a destructive ! when it failed), SourceNavCount a CountSource hook's read. Its type, box and colours are the theme's sidebar-metrics / sidebar-palette sidebarCount… tokens (the attention tone its own fill, ink, weight and box, defaulting to the plain count's), so an app hands a count over as data and never draws one out of the theme's reach. App-shell nav entries (useCount, a CountSource), pane section heads (count, a read) and tree rows (count) draw through it.",
  contributions: [],
} satisfies PluginDefinition;
