import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

export default [
  appExhibit({
    id: "image-viewer/with-extensions",
    label: "Image viewer · caller actions and a details panel",
    // No widths: the viewer fills the window, whatever box the thumbnails
    // sit in. Its docked / over-the-image panel follows the window's width.
    load: () => import("./internal/with-extensions"),
  }),
  appExhibit({
    id: "image-viewer/grid",
    label: "Image viewer · the grid of sixty images",
    // The viewer fills the window: no widths.
    load: () => import("./internal/grid"),
  }),
];
