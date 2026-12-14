/**
 * Math in a card's text, in LaTeX's own delimiters: `\( … \)` inline and
 * `\[ … \]` on a line of its own. Not `$ … $`: cards talk about money
 * ("bets $1", "$500M revenue"), and a dollar must stay a dollar. Between the
 * delimiters is TeX as written (KaTeX draws it); outside them, the field's own
 * text rules apply.
 */

/** A stretch of a card's text: words, or a formula. */
export type MathSegment =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "math"; readonly tex: string; readonly display: boolean };

export type MathSplit =
  | { readonly ok: true; readonly segments: readonly MathSegment[] }
  | { readonly ok: false; readonly problem: string };

const OPEN_RE = /\\\(|\\\[|\\\)|\\\]/g;

/** Split text into words and formulas, or say why its delimiters do not pair. */
export function splitMath(source: string): MathSplit {
  const segments: MathSegment[] = [];
  let at = 0;
  OPEN_RE.lastIndex = 0;
  for (;;) {
    const open = OPEN_RE.exec(source);
    if (open === null) break;
    const near = source.slice(open.index, open.index + 20);
    if (open[0] === "\\)" || open[0] === "\\]")
      return {
        ok: false,
        problem: `${open[0]} closes no formula (at "${near}")`,
      };
    const display = open[0] === "\\[";
    const close = display ? "\\]" : "\\)";
    const end = source.indexOf(close, open.index + 2);
    if (end === -1)
      return {
        ok: false,
        problem: `${open[0]} is never closed by ${close} (at "${near}")`,
      };
    const tex = source.slice(open.index + 2, end);
    const nested = /\\\(|\\\[|\\\)|\\\]/.exec(tex);
    if (nested !== null)
      return {
        ok: false,
        problem: `${nested[0]} inside a formula (at "${near}")`,
      };
    if (tex.trim() === "")
      return { ok: false, problem: `an empty formula (at "${near}")` };
    if (open.index > at)
      segments.push({ kind: "text", text: source.slice(at, open.index) });
    segments.push({ kind: "math", tex: tex.trim(), display });
    at = end + 2;
    OPEN_RE.lastIndex = at;
  }
  if (at < source.length)
    segments.push({ kind: "text", text: source.slice(at) });
  return { ok: true, segments };
}
