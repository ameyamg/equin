import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

export default [
  appExhibit({
    id: "image-viewer/with-extensions",
    label: "Image viewer · caller actions and a details panel",
    // No widths: the viewer fills the window, whatever box the thumbnails
    // sit in. Its docked / over-the-image panel follows the window's width.
    load: () => import("./internal/with-extensions"),
  }),
];
