import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit (it draws through the ui-kit and the fold clock of the
// running app). No writes: every fold and Done is the exhibit's own state.
export default [
  appExhibit({
    id: "row-fold/scroller-folds",
    label:
      "Folds in a scroller: a section at the end, Show fewer below its rows, a row leaving (Done)",
    widths: [1100],
    load: () => import("./internal/scroller-folds"),
  }),
];
