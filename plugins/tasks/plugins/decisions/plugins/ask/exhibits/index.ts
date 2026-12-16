import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: a real DecisionCard (with this plugin's Ask toggle in its
// answer actions) on fixture data, at the end of an owned scroller. No
// writes: the decision exists only here; opening the chat reads nothing back.
export default [
  appExhibit({
    id: "decisions/ask-in-scroller",
    label:
      "An open decision's card at the end of an owned scroller: its Ask toggle opens the chat above itself and stays put",
    widths: [900],
    load: () => import("./internal/ask-in-scroller"),
  }),
];
