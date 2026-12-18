import { maskCode } from "@plugins/active-data/web";
import { heardCount, keyOfWord, wordKeys } from "./heard-words";

/**
 * The "heard to here" mark of a reply the user cut in on (voice mode): a
 * self-describing tag put into the markdown drawn, at the point the voice
 * reached, and drawn by the `read-aloud-cut` inline chip (copied, it is the
 * tag). Never a single character: `<Markdown>` claims a token by masking it
 * at equal length with a run that names its claim, which takes two
 * characters at least — a one-character mark is left as text
 * (`web/__tests__/cut-mark-chip.test.tsx` draws it for real).
 *
 * Inserted into the text, not painted over it: a CSS Highlight cannot add an
 * element, and the prose's DOM is React's.
 */
export const CUT_MARK = "<heard-to-here/>";
export const CUT_MARK_RE = /<heard-to-here\/>/g;

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

/**
 * `markdown` with {@link CUT_MARK} after the last of its words in `heard`
 * (matched in order as the painter matches them: `heardCount`), past that
 * word's trailing punctuation and markup ("change." — "**change**"). Never
 * inside code: a code span or block is masked before words are read (the
 * voice skips code). Nothing heard: the mark before the first word.
 */
export function insertCutMark(markdown: string, heard: string): string {
  const masked = maskCode(markdown);
  const words = [...masked.matchAll(WORD)].map((m) => ({
    key: keyOfWord(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
  if (words.length === 0) return markdown;
  const count = heardCount(words, wordKeys(heard));
  let at: number;
  if (count === 0) at = words[0]!.start;
  else {
    at = words[count - 1]!.end;
    // Its punctuation and closing markup stay with it, not after the mark.
    while (at < masked.length && /[^\s\p{L}\p{N}]/u.test(masked[at]!)) at++;
  }
  return `${markdown.slice(0, at)}${CUT_MARK}${markdown.slice(at)}`;
}
