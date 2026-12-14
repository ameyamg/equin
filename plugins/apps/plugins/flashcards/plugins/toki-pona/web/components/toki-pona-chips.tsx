import type { ReactElement } from "react";
import { declareNasinNanpa } from "../internal/font";
import { PONA_SITELEN_SITELEN_SVG } from "../internal/pona-sample";
import "./toki-pona-face.css";

/*
 * A face as a choice in the Show / Recall pickers (the prototype's `.chip`
 * contents): "pona" written in that face — the word itself in italics, its
 * sitelen pona glyph, its sitelen sitelen picture.
 */

export function TokiPonaTextSample(): ReactElement {
  return <i className="fc-tp-chip-word">pona</i>;
}

export function SitelenPonaSample(): ReactElement {
  declareNasinNanpa();
  return <span className="fc-tp-chip-sp">pona</span>;
}

export function SitelenSitelenSample(): ReactElement {
  return (
    <span
      className="fc-tp-chip-ss fc-tp-sitelen-sitelen"
      // The renderer's picture of "pona" (pona-sample.ts).
      dangerouslySetInnerHTML={{ __html: PONA_SITELEN_SITELEN_SVG }}
    />
  );
}

/**
 * A lesson's example after its title in the section picker (the prototype's
 * `.tn .nm .sp`): its Toki Pona half — the example is written
 * "toki — English" — in sitelen pona, muted.
 */
export function SitelenPonaExample({
  example,
}: {
  example: string;
}): ReactElement {
  declareNasinNanpa();
  const toki = example.split(" — ")[0]!.replace(/[.!?:]$/, "");
  return <span className="fc-tp-node-example">{toki}</span>;
}
