import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Flashcards } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import { sitelenPonaType, sitelenSitelenType, tokiPonaTextType } from "../core";
import { TokiPonaAskLine } from "./components/toki-pona-ask";
import {
  SitelenPonaExample,
  SitelenPonaSample,
  SitelenSitelenSample,
  TokiPonaTextSample,
} from "./components/toki-pona-chips";
import {
  SitelenPonaFace,
  SitelenSitelenFace,
  TokiPonaTextFace,
} from "./components/toki-pona-face";

export default {
  description:
    "The Toki Pona field types, web half: toki-pona-text (the word in the serif's italics; its sample \"pona\" in italics; its ask rows — the sentence in sitelen pona, its words and English, and a play button reading it aloud with the browser's speech synthesis in an Italian voice), sitelen-pona (drawn from its source by the nasin-nanpa 4.0.2 font, MIT, shipped as this plugin's own file and declared once through the FontFace API; a lesson's example in glyphs, a card's glyph in lists and the ask head) and sitelen-sitelen (the server-rendered SVG, coloured by the theme).",
  contributions: [
    Flashcards.FieldType({
      match: tokiPonaTextType.id,
      type: tokiPonaTextType,
      component: TokiPonaTextFace,
      Sample: TokiPonaTextSample,
      AskLine: TokiPonaAskLine,
    }),
    Flashcards.FieldType({
      match: sitelenPonaType.id,
      type: sitelenPonaType,
      component: SitelenPonaFace,
      Sample: SitelenPonaSample,
      Example: SitelenPonaExample,
    }),
    Flashcards.FieldType({
      match: sitelenSitelenType.id,
      type: sitelenSitelenType,
      component: SitelenSitelenFace,
      Sample: SitelenSitelenSample,
    }),
  ],
} satisfies PluginDefinition;
