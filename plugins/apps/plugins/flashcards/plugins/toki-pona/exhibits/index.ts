import { appExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";
import { flashcardsApp } from "@plugins/apps/plugins/flashcards/plugins/shell/core";

// An app exhibit, so the faces draw in the Flashcards theme (its fonts and
// colours). The field types' components themselves, not the Flashcards.FieldType dispatch:
// no Flashcards pane loads the decks plugin on the exhibit page yet.
export default [
  appExhibit({
    id: "flashcards-toki-pona/faces",
    label: "Toki Pona card — every face at every size",
    home: flashcardsApp,
    widths: [620],
    load: () => import("./internal/faces"),
  }),
];
