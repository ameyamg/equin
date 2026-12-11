import font from "./nasin-nanpa.otf";

/** The family sitelen pona is drawn in (`.fc-tp-sitelen-pona`). */
export const NASIN_NANPA_FAMILY = "nasin-nanpa";

let added = false;

/**
 * Declare the nasin-nanpa font (4.0.2, MIT — jan Itan; `nasin-nanpa.LICENSE`)
 * on the page once, the first time a Toki Pona face renders: a plugin-local
 * `@font-face` through the FontFace API, its file an asset of this plugin's
 * artifact (`framework/font-import`). The browser fetches it when text first
 * uses the family; `display: block` keeps the latin text from flashing in
 * its place. Called while a face renders (idempotent), so the family exists
 * before the face's first paint, never a frame after it.
 */
export function declareNasinNanpa(): void {
  if (added || typeof document === "undefined") return;
  added = true;
  document.fonts.add(
    new FontFace(
      NASIN_NANPA_FAMILY,
      `url(${JSON.stringify(font.src)}) format("${font.format}")`,
      {
        display: "block",
      },
    ),
  );
}
