/**
 * Markdown as a voice says it: the sentences of a (possibly still streaming)
 * markdown text, one per `say`, with what is only meant to be read left out.
 *
 * - **Left out**: fenced code blocks, tables, horizontal rules, images, URLs;
 *   markup characters (emphasis, inline code ticks, tags — a tag's text is
 *   kept, so `<go>file a task</go>` says "file a task").
 * - **Split**: at `.`, `!` or `?` (closing quotes and brackets kept with it)
 *   followed by whitespace — not after a known abbreviation, and not at an
 *   ellipsis (`...`, `…`), which the voice says as a hesitation; at the end
 *   of a paragraph, heading or list item.
 * - **Short first clause**: the text's first sentence is cut after its first
 *   clause (`,` `;` `:` or a spaced dash) of at least
 *   {@link FIRST_CLAUSE_MIN_WORDS} words, so the voice can start before the
 *   whole sentence has streamed and been generated.
 * - **Punctuation is kept** inside each sentence: the voice's rhythm comes
 *   from it (stage 0: an ellipsis or a dash makes a pause, a comma a short
 *   one).
 *
 * Streaming: with `closed: false` only sentences that can no longer change
 * are returned, so the result for any prefix of a text is a prefix of the
 * result for the whole text. A caller remembers how many it has said and
 * says the ones after that as the text grows; `closed: true` (the text is
 * complete) adds the tail.
 */
export function speakableSentences(
  markdown: string,
  opts: { closed: boolean },
): string[] {
  const out: string[] = [];
  for (const block of blocks(markdown, opts.closed)) {
    for (const raw of splitSentences(block.text, block.closed)) {
      const pieces =
        out.length === 0 ? splitFirstClause(raw.text, raw.closed) : [raw];
      for (const piece of pieces) {
        if (!piece.closed) continue;
        const said = clean(piece.text);
        if (said !== null) out.push(said);
      }
    }
  }
  return out;
}

/** The first clause is cut off once it has at least this many words. */
export const FIRST_CLAUSE_MIN_WORDS = 4;

interface Piece {
  text: string;
  /** Nothing appended to the text later can change this piece. */
  closed: boolean;
}

// ── Blocks ──────────────────────────────────────────────────────────────────

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^\s{0,3}(`{3,}|~{3,})\s*$/;
const TABLE = /^\s*\|/;
const RULE = /^\s{0,3}([-*_=])(\s*\1){2,}\s*$/;
const HEADING = /^\s{0,3}#{1,6}\s+/;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\]\s+)?/;
const QUOTE = /^\s{0,3}>\s?/;

/**
 * The prose blocks of the text (paragraphs, headings, list items), each with
 * whether it has ended. A line is classified by its start, so a line still
 * streaming is classified as it will be once complete.
 */
function blocks(markdown: string, closed: boolean): Piece[] {
  const lines = markdown.split("\n");
  // The last line is still being written unless the text is complete.
  const lastComplete = closed ? lines.length - 1 : lines.length - 2;
  const result: Piece[] = [];
  let current: { text: string; kind: "paragraph" | "item" } | null = null;
  let fence: string | null = null;

  const end = (): void => {
    if (current) result.push({ text: current.text, closed: true });
    current = null;
  };

  lines.forEach((line, i) => {
    const complete = i <= lastComplete;
    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line);
      if (close?.[1]?.startsWith(fence) && complete) fence = null;
      return;
    }
    const open = FENCE.exec(line);
    if (open?.[1]) {
      end();
      fence = open[1];
      return;
    }
    if (line.trim() === "" || TABLE.test(line) || RULE.test(line)) {
      // A blank line ends a paragraph only once it is a whole line.
      if (complete || line.trim() !== "") end();
      return;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      end();
      const text = line.slice(heading[0].length);
      if (complete) result.push({ text, closed: true });
      else current = { text, kind: "item" };
      return;
    }
    const item = LIST_ITEM.exec(line);
    if (item) {
      end();
      current = { text: line.slice(item[0].length), kind: "item" };
      return;
    }
    const text = line.replace(QUOTE, "");
    if (current) current.text += ` ${text}`;
    else current = { text, kind: "paragraph" };
  });
  if (current !== null) {
    const last: { text: string } = current;
    result.push({ text: last.text, closed });
  }
  return result;
}

// ── Sentences ───────────────────────────────────────────────────────────────

/** Words a full stop does not end a sentence after (lowercased, without the dot). */
const ABBREVIATIONS = new Set([
  "e.g",
  "i.e",
  "etc",
  "vs",
  "cf",
  "dr",
  "mr",
  "mrs",
  "ms",
  "st",
  "no",
  "approx",
]);

/** A sentence end: the mark, closing quotes / brackets / emphasis, then whitespace. */
const SENTENCE_END = /([.!?]+)(["'”’)\]*_`]*)(?=\s)/g;

function splitSentences(text: string, closed: boolean): Piece[] {
  const pieces: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(SENTENCE_END)) {
    const mark = m[1] ?? "";
    const at = m.index;
    if (mark.length > 1 && mark.startsWith("..")) continue; // an ellipsis
    if (mark === ".") {
      const word = /(\S+)$/.exec(text.slice(from, at))?.[1] ?? "";
      const bare = word.replace(/^["'“‘(\[*_`]+/, "").toLowerCase();
      if (ABBREVIATIONS.has(bare)) continue;
      // An initial ("J. Smith").
      if (/^[A-Z]$/.test(word)) continue;
    }
    const until = at + m[0].length;
    pieces.push({ text: text.slice(from, until), closed: true });
    from = until;
  }
  const tail = text.slice(from);
  if (tail.trim() !== "") pieces.push({ text: tail, closed });
  return pieces;
}

/** A clause end in a first sentence: `,` `;` `:` or a spaced dash, then whitespace. */
const CLAUSE_END = /(?:[,;:]|\s[-–—])(?=\s)/g;

function splitFirstClause(text: string, closed: boolean): Piece[] {
  for (const m of text.matchAll(CLAUSE_END)) {
    const until = m.index + m[0].length;
    const clause = text.slice(0, until);
    if (words(clean(clause) ?? "") < FIRST_CLAUSE_MIN_WORDS) continue;
    const rest = text.slice(until);
    // The whitespace after the clause end is seen: the clause is final.
    const first: Piece = { text: clause, closed: true };
    return rest.trim() === "" ? [first] : [first, { text: rest, closed }];
  }
  return [{ text, closed }];
}

function words(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

// ── Inline markup ───────────────────────────────────────────────────────────

/** What a voice says of one sentence's markdown, or null when nothing is left. */
function clean(text: string): string | null {
  const said = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links: their text
    .replace(/<(?:https?|mailto):[^>\s]*>/g, "") // autolinks
    .replace(/\bhttps?:\/\/\S+/g, "") // bare URLs
    .replace(/<\/?[A-Za-z][\w:-]*(?:\s[^<>]*)?\/?>/g, "") // tags (their text stays)
    .replace(/[*`~]+/g, "") // emphasis, inline code, strikethrough
    .replace(/(^|[\s(])_+|_+(?=$|[\s).,;:!?])/g, "$1") // _emphasis_, not snake_case
    .replace(/\s+/g, " ")
    .replace(/\s+([,;:.!?])/g, "$1")
    .trim();
  return /[\p{L}\p{N}]/u.test(said) ? said : null;
}

/**
 * How a said piece ends, for the pause after it: a `clause` (it ends on `,`
 * `;` `:` or a dash — the short first clause `speakableSentences` cuts, so
 * the voice can start early) runs on after a breath; anything else is a
 * `sentence` (a heading or list item without a full stop included).
 */
export function speakableBreak(said: string): "clause" | "sentence" {
  return /(?:[,;:]|\s[-–—])\s*$/.test(said) ? "clause" : "sentence";
}
