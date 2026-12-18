import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the count reads the live app's sidebar tokens.
export default [
  appExhibit({
    id: "app-shell/sidebar-count",
    label:
      "Row counts (nav-count): plain, attention and live, at the defaults and under a theme with an attention pill",
    widths: [240],
    load: () => import("./internal/sidebar-count"),
  }),
];
