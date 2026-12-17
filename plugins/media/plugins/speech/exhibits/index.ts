import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: it opens a speak session on this machine's speech host
// (nothing loads before its Speak press). The way to hear a voice by hand.
export default [
  appExhibit({
    id: "speech/speak",
    label: "Speak (local voice)",
    widths: [640],
    load: () => import("./internal/speak"),
  }),
];
