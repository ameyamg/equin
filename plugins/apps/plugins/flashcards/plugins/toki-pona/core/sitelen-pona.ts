/**
 * The glyph a proper name's letter is written with inside its name box
 * (cartouche): a word that starts with that letter, one glyph per letter, as
 * pu writes jan Pije as [pipi ijo jaki esun]. The keys are Toki Pona's
 * fourteen letters — the only letters a proper name may hold.
 */
export const NAME_LETTER_WORDS: Readonly<Record<string, string>> = {
  a: "alasa",
  e: "esun",
  i: "ijo",
  o: "oko",
  u: "uta",
  j: "jaki",
  k: "kasi",
  l: "lipu",
  m: "mun",
  n: "nena",
  p: "pipi",
  s: "sike",
  t: "telo",
  w: "waso",
};

/** A proper name: a capital, then lowercase letters, all from Toki Pona's alphabet. */
export const PROPER_NAME_RE = /^[AEIOUJKLMNPSTW][aeioujklmnpstw]*$/;

/**
 * What the nasin-nanpa font is given to draw a card's text in sitelen pona.
 *
 * - A proper name becomes its name box: `Kanata` → `[kasi alasa nena alasa
 *   telo alasa]` (the font draws `[…]` as a cartouche around the words).
 *   Drawn as typed, its letters would draw as latin letters and each `a` as
 *   the word `a`.
 * - Commas are dropped: the font draws `,` as a cartouche tick under the
 *   glyph before it, which reads as part of that glyph. `.` `!` `?` `:`
 *   draw as sitelen pona punctuation and are kept.
 *
 * `toki` is a checked payload's text (`TokiPonaPayloadSchema`).
 */
export function sitelenPonaText(toki: string): string {
  return toki
    .replace(/,/g, "")
    .split(" ")
    .map((word) => {
      const mark = /[.!?:]$/.exec(word)?.[0] ?? "";
      const bare = mark === "" ? word : word.slice(0, -1);
      if (!PROPER_NAME_RE.test(bare)) return word;
      const glyphs = [...bare.toLowerCase()].map((letter) => {
        const glyph = NAME_LETTER_WORDS[letter];
        if (glyph === undefined)
          throw new Error(`"${bare}": "${letter}" is not a Toki Pona letter`);
        return glyph;
      });
      return `[${glyphs.join(" ")}]${mark}`;
    })
    .join(" ");
}
