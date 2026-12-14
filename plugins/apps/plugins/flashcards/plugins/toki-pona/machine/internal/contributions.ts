import type {
  FieldDerive,
  Generator,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  sitelenSitelenType,
  TOKI_PONA_SENTENCES,
  TokiTextSchema,
} from "../../core";
import { generateTokiPonaSentences } from "./generate";
import { renderSitelenSitelen } from "./renderer";

/** sitelen sitelen's maker: each card's picture, rendered from its text on write. */
export const sitelenSitelenDerive: FieldDerive = {
  type: sitelenSitelenType.id,
  async derive(sources) {
    const texts = sources.map((s) => TokiTextSchema.parse(s));
    const renders = await renderSitelenSitelen(texts);
    return renders.map((r) =>
      r.ok ? { ok: true, value: r.svg } : { ok: false, problems: r.problems },
    );
  },
};

/** "10 more" sentences for a Toki Pona lesson. */
export const tokiPonaSentences: Generator = {
  id: TOKI_PONA_SENTENCES,
  generate: generateTokiPonaSentences,
};
