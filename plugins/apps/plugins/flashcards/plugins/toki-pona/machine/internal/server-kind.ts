import type { CardKindWriterSpec } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { TokiPonaPayloadSchema, tokiPonaKind } from "../../core";
import { generateTokiPonaSentences } from "./generate";
import { renderSitelenSitelen } from "./renderer";

/**
 * The Toki Pona kind's writer: each card's sitelen sitelen picture, rendered
 * on write, and more sentences for a lesson.
 */
export const tokiPonaWriter: CardKindWriterSpec = {
  kind: tokiPonaKind,
  async derive(payloads) {
    const texts = payloads.map((p) => TokiPonaPayloadSchema.parse(p).toki);
    const renders = await renderSitelenSitelen(texts);
    return renders.map((r) =>
      r.ok
        ? { ok: true, derived: { sitelenSitelenSvg: r.svg } }
        : { ok: false, problems: r.problems },
    );
  },
  generate: generateTokiPonaSentences,
};
