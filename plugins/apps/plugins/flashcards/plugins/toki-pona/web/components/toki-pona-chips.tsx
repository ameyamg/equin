import type { ReactElement } from "react";
import type { CardJson } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { sitelenPonaText, TOKI_FACES, TokiPonaPayloadSchema } from "../../core";
import { declareNasinNanpa } from "../internal/font";
import { PONA_SITELEN_SITELEN_SVG } from "../internal/pona-sample";
import "./toki-pona-face.css";

/**
 * A face as a choice in the Show / Recall pickers (the prototype's `.chip`
 * contents): English by its name, the other three as "pona" written in that
 * face — the word itself in italics, its sitelen pona glyph, its sitelen
 * sitelen picture.
 */
export function TokiPonaFaceChip({ face }: { face: string }): ReactElement {
  declareNasinNanpa();
  switch (face) {
    case TOKI_FACES.english:
      return <span>English</span>;
    case TOKI_FACES.word:
      return <i className="fc-tp-chip-word">pona</i>;
    case TOKI_FACES.sitelenPona:
      return <span className="fc-tp-chip-sp">pona</span>;
    case TOKI_FACES.sitelenSitelen:
      return (
        <span
          className="fc-tp-chip-ss fc-tp-sitelen-sitelen"
          // The renderer's picture of "pona" (pona-sample.ts).
          dangerouslySetInnerHTML={{ __html: PONA_SITELEN_SITELEN_SVG }}
        />
      );
    default:
      throw new Error(`Toki Pona cards have no face "${face}"`);
  }
}

/**
 * A lesson's example after its title in the section picker (the prototype's
 * `.tn .nm .sp`): its Toki Pona half — the example is written
 * "toki — English" — in sitelen pona, muted.
 */
export function TokiPonaNodeExample({
  example,
}: {
  example: string;
}): ReactElement {
  declareNasinNanpa();
  const toki = example.split(" — ")[0]!.replace(/[.!?:]$/, "");
  return <span className="fc-tp-node-example">{toki}</span>;
}

/**
 * A card named in a list (the prototype's finish screen, `.missed > span`):
 * its sitelen pona glyph, then the text itself.
 */
export function TokiPonaCardChip({
  payload,
}: {
  payload: CardJson;
  derived: CardJson | null;
}): ReactElement {
  declareNasinNanpa();
  const card = TokiPonaPayloadSchema.parse(payload);
  return (
    <>
      <span className="fc-tp-chip-glyph">{sitelenPonaText(card.toki)}</span>
      {card.toki}
    </>
  );
}
