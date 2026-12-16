import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// App exhibits: a real DataView reads the field-type slots and the view
// registry, so it needs the running app. Generated pictures, no writes: view
// edits (the zoom included) are drafts.
export default [
  appExhibit({
    id: "masonry/pictures",
    label: "Masonry: every zoom stage, and grouped by day",
    widths: [420, 900, 1280],
    load: () => import("./internal/few"),
  }),
  appExhibit({
    id: "masonry/live",
    label: "Masonry: pictures arriving at the head and removed, live",
    widths: [1280],
    load: () => import("./internal/live"),
  }),
  appExhibit({
    id: "masonry/live-owned",
    label: "Masonry: the live pictures in a scroller the scroll owner owns",
    widths: [1280],
    load: () => import("./internal/live-owned"),
  }),
  appExhibit({
    id: "masonry/thousands",
    label: "Masonry: 3,000 pictures (windowed)",
    widths: [1280],
    load: () => import("./internal/thousands"),
  }),
];
