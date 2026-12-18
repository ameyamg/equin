import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the section cards and code blocks wear the app's theme.
// Fixture data, no server and no writes.
export default [
  appExhibit({
    id: "debug/detail-pane",
    label:
      "A Debug detail pane in an owned scroller: folding section cards, meta grids and bounded code blocks that scroll inside it",
    widths: [720],
    load: () => import("./internal/detail-pane"),
  }),
];
