import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit (it draws through the ui-kit, the fold clock and the scroll
// owner of the running app). No writes: every swap is the exhibit's own state.
export default [
  appExhibit({
    id: "collapsible/fold-swaps",
    label:
      "Swaps of two contents of one shape, a toggle under each, in scrollers with nothing to scroll by",
    widths: [1100],
    load: () => import("./internal/fold-swaps"),
  }),
];
