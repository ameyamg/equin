/**
 * Marked text: an answer's few marks in HTML spelling — `<b>…</b>` for bold,
 * `<br>` for a line break, and the entities `&lt; &gt; &amp; &quot; &#39;`
 * for the characters they stand for. A `<` before a space, digit or symbol
 * is the character itself (`p < 0.05`); one that starts any other tag
 * (`<i>`, `</p>`) is refused — write `&lt;`. The text is never handed to the
 * browser as HTML: the page draws the parsed runs. Math (`math.ts`) —
 * `\( … \)` or `\[ … \]` — is TeX, read as written: no mark or entity
 * inside it, and it may sit inside bold.
 */

import { splitMath } from "./math";

/** One run of marked text: some characters or a formula, bold or not, or a line break. */
export type MarkedRun =
  | { readonly kind: "text"; readonly text: string; readonly bold: boolean }
  | {
      readonly kind: "math";
      readonly tex: string;
      readonly display: boolean;
      readonly bold: boolean;
    }
  | { readonly kind: "br" };

export type MarkedParse =
  | { readonly ok: true; readonly runs: readonly MarkedRun[] }
  | { readonly ok: false; readonly problem: string };

const ENTITIES: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
};

const TOKEN_RE =
  /<b>|<\/b>|<br\s*\/?>|&(?:lt|gt|amp|quot|#39);|<(?=[A-Za-z/!?])/gi;

/** Parse marked text into runs, or say why it is not marked text. */
export function parseMarked(source: string): MarkedParse {
  const runs: MarkedRun[] = [];
  let bold = false;
  let text = "";
  const flush = () => {
    if (text === "") return;
    const last = runs.at(-1);
    if (last?.kind === "text" && last.bold === bold)
      runs[runs.length - 1] = { kind: "text", text: last.text + text, bold };
    else runs.push({ kind: "text", text, bold });
    text = "";
  };
  const split = splitMath(source);
  if (!split.ok) return split;
  for (const segment of split.segments) {
    if (segment.kind === "math") {
      flush();
      runs.push({
        kind: "math",
        tex: segment.tex,
        display: segment.display,
        bold,
      });
      continue;
    }
    const problem = parseMarks(segment.text);
    if (problem !== null) return { ok: false, problem };
  }
  if (bold) return { ok: false, problem: "<b> is never closed" };
  flush();
  return { ok: true, runs };

  /** Parse one stretch of words into runs; a problem, or null. */
  function parseMarks(part: string): string | null {
    let at = 0;
    for (const m of part.matchAll(TOKEN_RE)) {
      text += part.slice(at, m.index);
      at = m.index + m[0].length;
      const token = m[0].toLowerCase();
      if (token === "<") {
        const near = part.slice(m.index, m.index + 12);
        return `only <b>, </b> and <br> are tags: write a literal < before a letter as &lt; (at "${near}")`;
      }
      if (token === "<b>") {
        if (bold) return "<b> inside <b>";
        flush();
        bold = true;
      } else if (token === "</b>") {
        if (!bold) return "</b> without <b>";
        flush();
        bold = false;
      } else if (token.startsWith("<br")) {
        flush();
        runs.push({ kind: "br" });
      } else {
        text += ENTITIES[token]!;
      }
    }
    text += part.slice(at);
    return null;
  }
}

/** The characters of marked text, without its marks (a line break as a space, a formula as its TeX). */
export function markedPlainText(runs: readonly MarkedRun[]): string {
  return runs
    .map((r) => (r.kind === "br" ? " " : r.kind === "math" ? r.tex : r.text))
    .join("");
}
