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
  appExhibit({
    id: "scroll/follower-frames",
    label:
      "A stick-to-bottom follower whose stream grows on every animation frame",
    widths: [900],
    load: () => import("./internal/follower-frames"),
  }),
  appExhibit({
    id: "scroll/unanchored",
    label:
      "An owned scroller with nothing to anchor on (its one child out of the flow): scrolled and settled, it keeps its offset",
    widths: [900],
    load: () => import("./internal/unanchored"),
  }),
];
