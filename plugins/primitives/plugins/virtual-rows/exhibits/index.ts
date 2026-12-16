import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit (it draws through the ui-kit and the fold clock of the
// running app). No writes: every fold and growth is the exhibit's own state.
export default [
  appExhibit({
    id: "virtual-rows/owned-window",
    label:
      "Windowed rows in an owned scroller: groups folding, rows growing above the reader, rows measured larger than their estimate",
    widths: [1100],
    load: () => import("./internal/owned-window"),
  }),
];
