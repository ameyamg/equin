import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the count reads the live app's sidebar tokens.
export default [
  appExhibit({
    id: "app-shell/sidebar-count",
    label: "Sidebar nav row count (default, and a theme's count pill)",
    widths: [240],
    load: () => import("./internal/sidebar-count"),
  }),
];
