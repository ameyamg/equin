import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Flashcards } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import { tokiPonaKind } from "../core";
import { TokiPonaFace } from "./components/toki-pona-face";
import { TokiPonaAskLine, TokiPonaCardGlyph } from "./components/toki-pona-ask";
import {
  TokiPonaCardChip,
  TokiPonaFaceChip,
  TokiPonaNodeExample,
} from "./components/toki-pona-chips";

export default {
  description:
    "The Toki Pona card kind, web half: its faces — English (its meanings together), sitelen pona (the latin text in the nasin-nanpa 4.0.2 font, MIT, shipped as this plugin's own file and declared once through the FontFace API), sitelen sitelen (the server-rendered SVG, coloured by the theme) and the word — its face chips (\"pona\" in each face, for the Show / Recall pickers), a lesson's example in sitelen pona, a card named in a list (its glyph and its text), and its parts of the round's ask thread: the card's glyph in the thread's head and a reply's row (the sentence in sitelen pona, its words and English, and a play button reading it aloud with the browser's speech synthesis in an Italian voice).",
  contributions: [
    Flashcards.CardKind({
      match: tokiPonaKind.id,
      kind: tokiPonaKind,
      component: TokiPonaFace,
      FaceChip: TokiPonaFaceChip,
      NodeExample: TokiPonaNodeExample,
      CardChip: TokiPonaCardChip,
      CardGlyph: TokiPonaCardGlyph,
      AskLine: TokiPonaAskLine,
    }),
  ],
} satisfies PluginDefinition;
