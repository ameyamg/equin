import type { ReactElement } from "react";
import type { CardFaceProps } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  TOKI_FACES,
  TokiPonaDerivedSchema,
  TokiPonaPayloadSchema,
  sitelenPonaText,
} from "../../core";
import { declareNasinNanpa } from "../internal/font";
import "./toki-pona-face.css";

/**
 * One face of a Toki Pona card: its English meanings (together), its
 * sitelen pona (the nasin-nanpa font's ligatures over the latin text, a
 * proper name in its name box), its
 * sitelen sitelen (the picture the server rendered when the card was
 * written) or the word itself. A card written where the renderer does not
 * run (the website's demo, whose seed has no Toki Pona server kind) holds no
 * picture: its sitelen sitelen is left out of the revealed card's other
 * faces, and says so where it is the face asked.
 */
export function TokiPonaFace({
  face,
  payload,
  derived,
  size,
}: CardFaceProps): ReactElement | null {
  declareNasinNanpa();
  const card = TokiPonaPayloadSchema.parse(payload);
  const long = card.toki.includes(" ") ? "" : undefined;
  const common = { "data-size": size, "data-long": long };
  switch (face) {
    case TOKI_FACES.english:
      return (
        <div className="fc-tp-face fc-tp-english" {...common}>
          {card.meanings.join("; ")}
        </div>
      );
    case TOKI_FACES.word:
      return (
        <div className="fc-tp-face fc-tp-word" {...common}>
          {card.toki}
        </div>
      );
    case TOKI_FACES.sitelenPona:
      return (
        <div className="fc-tp-face fc-tp-sitelen-pona" {...common}>
          {sitelenPonaText(card.toki)}
        </div>
      );
    case TOKI_FACES.sitelenSitelen: {
      if (derived === null)
        return size === "chip" ? null : (
          <Text tone="muted">No sitelen sitelen picture for this card.</Text>
        );
      const svg = TokiPonaDerivedSchema.parse(derived).sitelenSitelenSvg;
      return (
        <div
          className="fc-tp-face fc-tp-sitelen-sitelen"
          {...common}
          // The renderer's SVG, made on the server from the pinned
          // sitelen-sitelen-renderer and stored with the card.
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      );
    }
    default:
      return <Text tone="muted">Toki Pona cards have no face “{face}”.</Text>;
  }
}
