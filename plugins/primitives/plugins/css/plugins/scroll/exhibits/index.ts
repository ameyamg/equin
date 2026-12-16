import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: a stick-to-bottom follower drawn by the running app's
// `<Scroll>` and auto-scroll's follower. No writes: the stream is the
// exhibit's own timer.
export default [
  appExhibit({
    id: "scroll/follower",
    label:
      "A stick-to-bottom follower: rows streaming in, the last one growing, jump to bottom",
    widths: [900],
    load: () => import("./internal/follower"),
  }),
];
