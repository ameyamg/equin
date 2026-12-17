import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the block editor needs every contributed block type, which
// only the live app provides. In memory (`persist={false}`): typing, folds and
// drags write nothing.
export default [
  appExhibit({
    id: "pages/long-page",
    label:
      "A long page in an owned scroller (the Pages pane's shape): typing, Enter, folds, drag and Ctrl+F",
    widths: [900],
    load: () => import("./internal/long-page"),
  }),
  appExhibit({
    id: "pages/long-page-cost",
    label: "A 700-block page in an owned scroller (typing cost)",
    widths: [900],
    load: () => import("./internal/long-page-cost"),
  }),
  appExhibit({
    id: "pages/long-page-cost-unowned",
    label:
      "The same 700-block page, its scroller unowned (typing cost baseline)",
    widths: [900],
    load: () => import("./internal/long-page-cost-unowned"),
  }),
];
