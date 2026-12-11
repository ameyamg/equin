import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the player loads YouTube's IFrame API, which needs the live
// page (a real origin), not the bare measurer.
export default [
  appExhibit({
    id: "youtube/mix",
    label: "YouTube player: a video, then its Mix",
    widths: [480, 760],
    load: () => import("./internal/mix"),
  }),
];
