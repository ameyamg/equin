import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";

// An app exhibit: the cards' chevrons, icons and file chips need the running
// app (theme, icon sprites).
export default [
  appExhibit({
    id: "flashcards-tool-cards/outcomes",
    label: "Flashcards deck tools: every outcome of read, write and import",
    widths: [760],
    load: () => import("./internal/cards"),
  }),
];
