import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Flashcards } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import { tokiPonaKind } from "../core";
import { TokiPonaFace } from "./components/toki-pona-face";
import {
  TokiPonaCardChip,
  TokiPonaFaceChip,
  TokiPonaNodeExample,
} from "./components/toki-pona-chips";

export default {
  description:
    "The Toki Pona card kind, web half: its faces — English (its meanings together), sitelen pona (the latin text in the nasin-nanpa 4.0.2 font, MIT, shipped as this plugin's own file and declared once through the FontFace API), sitelen sitelen (the server-rendered SVG, coloured by the theme) and the word — its face chips (\"pona\" in each face, for the Show / Recall pickers), a lesson's example in sitelen pona, and a card named in a list (its glyph and its text).",
  contributions: [
    Flashcards.CardKind({
      match: tokiPonaKind.id,
      kind: tokiPonaKind,
      component: TokiPonaFace,
      FaceChip: TokiPonaFaceChip,
      NodeExample: TokiPonaNodeExample,
      CardChip: TokiPonaCardChip,
    }),
  ],
} satisfies PluginDefinition;
