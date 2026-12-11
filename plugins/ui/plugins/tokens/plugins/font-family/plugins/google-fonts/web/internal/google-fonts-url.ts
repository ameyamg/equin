import type { OpticalAxes } from "./google-font-catalog";

// Discrete weights every font on Google Fonts is guaranteed to expose. A
// `wght@100..900` range request 400-errors (font silently fails to load) for
// fonts that don't ship the full variable axis, so we list concrete weights
// and let the API serve the nearest available for each.
const REQUESTED_WEIGHTS = [400, 500, 600, 700];

/**
 * The css2 stylesheet URL for one family. A family with an optical-size axis
 * is asked for its whole `opsz` range (`opsz,wght@9..144,400;…`), so the
 * browser reshapes its letters at each size (`font-optical-sizing: auto`) as
 * the font is designed to — without it Google serves one fixed optical size.
 * Its weights are the requested ones inside its `wght` axis (a weight outside
 * the axis 400-errors the whole sheet); a family with `opsz` and no `wght`
 * gets the range alone.
 */
export function buildGoogleFontsUrl(
  familyName: string,
  axes: OpticalAxes | undefined,
): string {
  const encoded = familyName.replace(/ /g, "+");
  const sheet = (spec: string) =>
    `https://fonts.googleapis.com/css2?family=${encoded}:${spec}&display=swap`;
  if (axes === undefined) return sheet(`wght@${REQUESTED_WEIGHTS.join(";")}`);
  const opsz = `${axes.opsz[0]}..${axes.opsz[1]}`;
  if (axes.wght === null) return sheet(`opsz@${opsz}`);
  const [min, max] = axes.wght;
  const weights = REQUESTED_WEIGHTS.filter((w) => w >= min && w <= max);
  if (weights.length === 0)
    throw new Error(
      `${familyName}: no requested weight lies in its wght axis ${min}..${max}`,
    );
  return sheet(`opsz,wght@${weights.map((w) => `${opsz},${w}`).join(";")}`);
}
